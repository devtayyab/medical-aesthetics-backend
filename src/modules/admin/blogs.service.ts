import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { BlogCategory, BlogPost } from '../clinics/entities/blog.entity';

@Injectable()
export class BlogsService {
    constructor(
        @InjectRepository(BlogCategory)
        private blogCategoryRepository: Repository<BlogCategory>,
        @InjectRepository(BlogPost)
        private blogPostRepository: Repository<BlogPost>,
    ) { }

    // Categories
    /** Admin list: every category (also the empty ones), with how many articles each one holds. */
    async getCategories() {
        const categories = await this.blogCategoryRepository.find({
            relations: ['posts'],
            order: { name: 'ASC' },
        });
        return categories.map((category) => {
            const posts = category.posts || [];
            return {
                id: category.id,
                name: category.name,
                slug: category.slug,
                createdAt: category.createdAt,
                postCount: posts.length,
                publishedPostCount: posts.filter((p) => p.isPublished).length,
                // Titles only — the article bodies are not needed to manage categories.
                posts: posts.map((p) => ({ id: p.id, title: p.title, slug: p.slug, isPublished: p.isPublished })),
            };
        });
    }

    private slugify(value: string) {
        return value
            .toLowerCase()
            .normalize('NFD')
            .replace(/[̀-ͯ]/g, '')
            .replace(/[^a-z0-9Ͱ-Ͽ]+/g, '-')
            .replace(/^-+|-+$/g, '');
    }

    /** Another category already using this name (case-insensitive), if any. */
    private async findCategoryByName(name: string, exceptId?: string) {
        const qb = this.blogCategoryRepository.createQueryBuilder('category')
            .where('LOWER(TRIM(category.name)) = LOWER(:name)', { name });
        if (exceptId) qb.andWhere('category.id != :exceptId', { exceptId });
        return qb.getOne();
    }

    async createCategory(data: { name: string; slug: string }) {
        const name = (data?.name || '').trim();
        if (!name) throw new BadRequestException('Category name is required');
        if (await this.findCategoryByName(name)) {
            throw new ConflictException(`A category named "${name}" already exists`);
        }
        const category = this.blogCategoryRepository.create({
            name,
            slug: (data.slug || '').replace(/^-+|-+$/g, '') || this.slugify(name) || 'category',
        });
        const saved = await this.blogCategoryRepository.save(category);
        return { ...saved, postCount: 0, publishedPostCount: 0, posts: [] };
    }

    /**
     * Rename a category. Articles point at the category by id, so they all follow the new name
     * automatically — nothing has to be rewritten on the posts.
     */
    async updateCategory(id: string, data: { name?: string; slug?: string }) {
        const category = await this.blogCategoryRepository.findOne({ where: { id } });
        if (!category) throw new NotFoundException('Category not found');

        const name = (data?.name || '').trim();
        if (!name) throw new BadRequestException('Category name is required');
        if (await this.findCategoryByName(name, id)) {
            throw new ConflictException(`A category named "${name}" already exists`);
        }

        category.name = name;
        const slug = (data.slug || '').trim().replace(/^-+|-+$/g, '') || this.slugify(name);
        if (slug) category.slug = slug;
        await this.blogCategoryRepository.save(category);

        const postCount = await this.blogPostRepository.count({ where: { categoryId: id } });
        const publishedPostCount = await this.blogPostRepository.count({ where: { categoryId: id, isPublished: true } });
        return { id: category.id, name: category.name, slug: category.slug, createdAt: category.createdAt, postCount, publishedPostCount };
    }

    /**
     * Delete a category. An empty one is simply removed. One that still holds articles is refused
     * unless `moveToCategoryId` names another category to move those articles to first.
     */
    async deleteCategory(id: string, moveToCategoryId?: string) {
        const category = await this.blogCategoryRepository.findOne({ where: { id } });
        if (!category) throw new NotFoundException('Category not found');

        const target = (moveToCategoryId || '').trim();
        if (target && target === id) {
            throw new BadRequestException('Articles cannot be moved to the category being deleted');
        }

        return this.blogCategoryRepository.manager.transaction(async (manager) => {
            const postCount = await manager.count(BlogPost, { where: { categoryId: id } });
            let movedPosts = 0;

            if (postCount > 0) {
                if (!target) {
                    throw new ConflictException(
                        `The category "${category.name}" still has ${postCount} article(s). Move them to another category or delete them first.`,
                    );
                }
                const targetCategory = await manager.findOne(BlogCategory, { where: { id: target } });
                if (!targetCategory) throw new NotFoundException('Target category not found');
                const result = await manager.update(BlogPost, { categoryId: id }, { categoryId: target });
                movedPosts = result.affected ?? postCount;
            }

            await manager.delete(BlogCategory, { id });
            return { success: true, id, movedPosts, movedToCategoryId: movedPosts > 0 ? target : null };
        });
    }

    // Posts
    async getPosts(query?: { search?: string }) {
        const qb = this.blogPostRepository.createQueryBuilder('post')
            .leftJoinAndSelect('post.category', 'category')
            .leftJoinAndSelect('post.author', 'author')
            .orderBy('post.createdAt', 'DESC');

        if (query?.search) {
            qb.andWhere('(post.title ILIKE :search OR category.name ILIKE :search)', {
                search: `%${query.search}%`,
            });
        }

        return qb.getMany();
    }

    async getPostById(id: string) {
        const post = await this.blogPostRepository.findOne({ where: { id }, relations: ['category', 'author'] });
        if (!post) throw new NotFoundException('Post not found');
        return post;
    }

    /**
     * What an anonymous visitor may see of a post: the author is reduced to a name, never the
     * account (email, role, last login, referral code...).
     */
    private toPublicPost(post: BlogPost) {
        const { author, authorId, ...rest } = post as any;
        return {
            ...rest,
            author: author ? { firstName: author.firstName || '', lastName: author.lastName || '' } : null,
        };
    }

    /**
     * Categories with their PUBLISHED posts only (drafts never leave the admin). A category with
     * no published article is left out: visitors would only get an empty list by picking it.
     */
    async getPublicCategories() {
        const categories = await this.blogCategoryRepository.find({ relations: ['posts'], order: { name: 'ASC' } });
        return categories
            .map((category) => ({
                ...category,
                posts: (category.posts || [])
                    .filter((p) => p.isPublished)
                    .map((p) => ({ id: p.id, title: p.title, slug: p.slug })),
            }))
            .filter((category) => category.posts.length > 0);
    }

    async getPublicPosts(query?: { search?: string; categoryId?: string }) {
        const qb = this.blogPostRepository.createQueryBuilder('post')
            .leftJoinAndSelect('post.category', 'category')
            .leftJoinAndSelect('post.author', 'author')
            .where('post.isPublished = :isPublished', { isPublished: true })
            .orderBy('post.publishedAt', 'DESC');

        if (query?.search) {
            qb.andWhere('(post.title ILIKE :search OR category.name ILIKE :search)', {
                search: `%${query.search}%`,
            });
        }
        if (query?.categoryId) {
            qb.andWhere('post.categoryId = :categoryId', { categoryId: query.categoryId });
        }

        return (await qb.getMany()).map((post) => this.toPublicPost(post));
    }

    async getPublicPostBySlug(slug: string) {
        const post = await this.blogPostRepository.findOne({
            where: { slug, isPublished: true },
            relations: ['category', 'author']
        });
        if (!post) throw new NotFoundException('Post not found');
        return this.toPublicPost(post);
    }

    async createPost(data: any) {
        const post = this.blogPostRepository.create({
            ...data,
            publishedAt: data.isPublished ? new Date() : null,
        });
        return this.blogPostRepository.save(post);
    }

    async updatePost(id: string, data: any) {
        const post = await this.getPostById(id);
        if (!post.isPublished && data.isPublished) {
            data.publishedAt = new Date();
        }
        Object.assign(post, data);
        return this.blogPostRepository.save(post);
    }

    async deletePost(id: string) {
        await this.blogPostRepository.delete(id);
        return { success: true };
    }
}
