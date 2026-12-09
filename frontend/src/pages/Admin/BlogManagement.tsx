import React, { useEffect, useState } from 'react';
import { PenTool, Plus, BookOpen, Search, Trash2, Tag as TagIcon, Eye, EyeOff, Pencil, Check, X, FolderCog } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { adminAPI } from '@/services/api';
import { confirmDialog } from '@/components/molecules/ConfirmDialog';
import { useDispatch, useSelector } from 'react-redux';
import {
 fetchBlogCategories,
 fetchBlogPosts,
 createBlogCategory,
 createBlogPost,
 updateBlogPost,
 toggleBlogPostStatus,
 deleteBlogPost,
 fetchUsers
} from '@/store/slices/adminSlice';
import type { AppDispatch, RootState } from '@/store';
import ImageUpload from '@/components/atoms/ImageUpload';

import { getImageUrl } from "@/utils/imageUrl";
import { useLanguage } from "@/hooks/useLanguage";

export const BlogManagement: React.FC = () => {
 const dispatch = useDispatch<AppDispatch>();
 const { isGreek } = useLanguage();
 const t = (el: string, en: string) => (isGreek ? el : en);
 const { blogCategories, blogPosts, users, isLoading } = useSelector((state: RootState) => state.admin);
 const [searchTerm, setSearchTerm] = useState('');
 const [showCategoryModal, setShowCategoryModal] = useState(false);
 const [showPostModal, setShowPostModal] = useState(false);
 const [editingPostId, setEditingPostId] = useState<string | null>(null);

 // Forms state
 const [catName, setCatName] = useState('');
 const [postTitle, setPostTitle] = useState('');
 const [postSlug, setPostSlug] = useState('');
 const [postContent, setPostContent] = useState('');
 const [postCategory, setPostCategory] = useState('');
 const [postImageUrl, setPostImageUrl] = useState('');
 const [postAuthorId, setPostAuthorId] = useState('');
 const [postScheduledAt, setPostScheduledAt] = useState('');

 // Category management state
 const [showManageCategories, setShowManageCategories] = useState(false);
 const [renamingCategoryId, setRenamingCategoryId] = useState<string | null>(null);
 const [renameValue, setRenameValue] = useState('');
 const [deletingCategory, setDeletingCategory] = useState<any | null>(null);
 const [moveToCategoryId, setMoveToCategoryId] = useState('');
 const [categoryBusy, setCategoryBusy] = useState(false);

 useEffect(() => {
 if (postTitle && !postSlug) {
 setPostSlug(postTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-'));
 }
 }, [postTitle]);

 useEffect(() => {
 dispatch(fetchBlogCategories());
 dispatch(fetchBlogPosts(''));
 if (!users || users.length === 0) {
 dispatch(fetchUsers());
 }
 }, [dispatch, users?.length]);

 const handleSearch = (e: React.ChangeEvent<HTMLInputElement>) => {
 const val = e.target.value;
 setSearchTerm(val);
 dispatch(fetchBlogPosts(val));
 };

 const handleSaveCategory = async () => {
 if (!catName.trim()) return;
 const slug = catName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
 const result = await dispatch(createBlogCategory({ name: catName.trim(), slug }));
 if (createBlogCategory.rejected.match(result)) {
 toast.error(t('Η κατηγορία δεν δημιουργήθηκε. Ίσως υπάρχει ήδη κατηγορία με αυτό το όνομα.', 'The category was not created. A category with this name may already exist.'));
 return;
 }
 setCatName('');
 setShowCategoryModal(false);
 };

 // ── Category management (rename / delete) ──
 const categoryPostCount = (c: any): number =>
 typeof c?.postCount === 'number' ? c.postCount : Array.isArray(c?.posts) ? c.posts.length : 0;

 const apiErrorMessage = (err: any, fallback: string) => {
 const msg = err?.response?.data?.message;
 return (Array.isArray(msg) ? msg.join(', ') : msg) || fallback;
 };

 const openManageCategories = () => {
 setRenamingCategoryId(null);
 setDeletingCategory(null);
 dispatch(fetchBlogCategories()); // fresh article counts
 setShowManageCategories(true);
 };

 const startRenameCategory = (c: any) => {
 setRenamingCategoryId(c.id);
 setRenameValue(c.name || '');
 };

 const handleRenameCategory = async (c: any) => {
 const name = renameValue.trim();
 if (!name) return;
 if (name === c.name) {
 setRenamingCategoryId(null);
 return;
 }
 setCategoryBusy(true);
 try {
 await adminAPI.updateBlogCategory(c.id, { name });
 toast.success(t('Η κατηγορία μετονομάστηκε', 'Category renamed'));
 setRenamingCategoryId(null);
 dispatch(fetchBlogCategories());
 dispatch(fetchBlogPosts(searchTerm)); // the articles table shows the category name
 } catch (err: any) {
 toast.error(apiErrorMessage(err, t('Η μετονομασία απέτυχε', 'Failed to rename the category')));
 } finally {
 setCategoryBusy(false);
 }
 };

 const deleteCategoryRequest = async (c: any, moveTo?: string) => {
 setCategoryBusy(true);
 try {
 await adminAPI.deleteBlogCategory(c.id, moveTo);
 toast.success(t('Η κατηγορία διαγράφηκε', 'Category deleted'));
 setDeletingCategory(null);
 setMoveToCategoryId('');
 if (postCategory === c.id) setPostCategory('');
 dispatch(fetchBlogCategories());
 if (moveTo) dispatch(fetchBlogPosts(searchTerm));
 } catch (err: any) {
 toast.error(apiErrorMessage(err, t('Η διαγραφή απέτυχε', 'Failed to delete the category')));
 dispatch(fetchBlogCategories());
 } finally {
 setCategoryBusy(false);
 }
 };

 const handleDeleteCategory = async (c: any) => {
 if (categoryPostCount(c) > 0) {
 // Not empty: the admin must choose where its articles go.
 setRenamingCategoryId(null);
 setMoveToCategoryId('');
 setDeletingCategory(c);
 return;
 }
 const ok = await confirmDialog({
 message: t(`Διαγραφή της κατηγορίας «${c.name}»; Η ενέργεια δεν αναιρείται.`, `Delete the category "${c.name}"? This cannot be undone.`),
 danger: true,
 });
 if (ok) deleteCategoryRequest(c);
 };

 const handleSavePost = () => {
 if (!postTitle.trim() || !postContent.trim() || !postCategory) return;
 const finalSlug = (postSlug.trim() || postTitle).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

 const postData = {
 title: postTitle,
 slug: finalSlug,
 content: postContent,
 categoryId: postCategory,
 imageUrl: postImageUrl,
 authorId: postAuthorId,
 scheduledAt: postScheduledAt || null,
 isPublished: false
 };

 if (editingPostId) {
 dispatch(updateBlogPost({ id: editingPostId, data: postData }));
 } else {
 dispatch(createBlogPost(postData));
 }

 setPostTitle('');
 setPostSlug('');
 setPostContent('');
 setPostCategory('');
 setPostImageUrl('');
 setPostAuthorId('');
 setPostScheduledAt('');
 setEditingPostId(null);
 setShowPostModal(false);
 };

 const handleEditPost = (post: any) => {
 setPostTitle(post.title || '');
 setPostSlug(post.slug || '');
 setPostContent(post.content || '');
 setPostCategory(post.categoryId || '');
 setPostImageUrl(post.imageUrl || '');
 setPostAuthorId(post.authorId || '');
 setPostScheduledAt(post.scheduledAt ? new Date(post.scheduledAt).toISOString().slice(0, 16) : '');
 setEditingPostId(post.id);
 setShowPostModal(true);
 };

 const handleOpenNewPostModal = () => {
 setPostTitle('');
 setPostSlug('');
 setPostContent('');
 setPostCategory('');
 setPostImageUrl('');
 setPostAuthorId('');
 setPostScheduledAt('');
 setEditingPostId(null);
 setShowPostModal(true);
 };

 return (
 <div className="mx-auto max-w-[1400px] px-4 py-8 sm:px-6 lg:px-8">
 <div className="flex flex-col gap-4 md:flex-row md:justify-between md:items-center mb-8">
 <div>
 <h1 className="text-2xl md:text-3xl font-bold text-gray-900">{t('Blog & Περιεχόμενο', 'Blog & Content')}</h1>
 <p className="text-sm text-gray-500 mt-1">{t('Διαχειριστείτε τα άρθρα του blog και το δυναμικό περιεχόμενο της εφαρμογής (κατηγορίες, συχνές ερωτήσεις)', 'Manage blog articles and dynamic app content (categories, FAQs)')}</p>
 </div>
 <div className="flex flex-wrap gap-3">
 <button
 onClick={openManageCategories}
 className="flex items-center gap-2 border border-gray-300 bg-white text-gray-700 px-4 py-2 font-bold rounded-lg hover:bg-gray-50 transition-colors"
 >
 <FolderCog className="w-5 h-5" /> {t('Κατηγορίες', 'Categories')}
 </button>
 <button
 onClick={() => setShowCategoryModal(true)}
 className="flex items-center gap-2 border border-gray-300 bg-white text-gray-700 px-4 py-2 font-bold rounded-lg hover:bg-gray-50 transition-colors"
 >
 <TagIcon className="w-5 h-5" /> {t('Νέα κατηγορία', 'New Category')}
 </button>
 <button
 onClick={handleOpenNewPostModal}
 className="flex items-center gap-2 bg-[#0B1120] text-white px-4 py-2 font-bold rounded-lg hover:bg-gray-800 transition-colors"
 >
 <Plus className="w-5 h-5" /> {t('Νέο άρθρο', 'New Article')}
 </button>
 </div>
 </div>

 <div className="bg-white rounded-xl shadow border border-gray-100 overflow-hidden">
 <div className="p-4 md:p-6 border-b border-gray-100 flex flex-col gap-4 md:flex-row md:justify-between md:items-center">
 <div>
 <h3 className="text-lg font-bold text-gray-800 mb-1">{t('Λίστα δημοσιεύσεων', 'Publications List')}</h3>
 <p className="text-sm text-gray-500">{t('Διαχειριστείτε όλα τα δημοσιευμένα ή πρόχειρα άρθρα', 'Manage all published or draft articles')}</p>
 </div>

 <div className="flex border border-gray-200 rounded-lg overflow-hidden max-w-sm w-full">
 <div className="bg-gray-50 px-3 flex items-center border-r border-gray-200">
 <Search className="w-5 h-5 text-gray-400" />
 </div>
 <input
 type="text"
 placeholder={t('Αναζήτηση τίτλων ή κατηγοριών...', 'Search titles or categories...')}
 className="w-full px-4 py-2 outline-none"
 value={searchTerm}
 onChange={handleSearch}
 />
 </div>
 </div>

 <div className="overflow-x-auto">
 <table className="min-w-full divide-y divide-gray-200">
 <thead className="bg-gray-50">
 <tr>
 <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">{t('Τίτλος', 'Title')}</th>
 <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">{t('Κατηγορία', 'Category')}</th>
 <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">{t('Ημερομηνία', 'Date')}</th>
 <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">{t('Κατάσταση', 'Status')}</th>
 <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">{t('Ενέργειες', 'Actions')}</th>
 </tr>
 </thead>
 <tbody className="bg-white divide-y divide-gray-200">
 {blogPosts?.map((post) => (
 <tr key={post.id} className="hover:bg-gray-50 transition-colors group">
 <td className="px-6 py-4 whitespace-nowrap">
 <div className="size-10 rounded-lg overflow-hidden mr-3 bg-gray-50 flex-shrink-0">
 {post.imageUrl ? (
 <img 
 src={getImageUrl(post.imageUrl)}
 alt={post.title || t('Μικρογραφία άρθρου', 'Blog post thumbnail')}
 className="w-full h-full object-contain"
 />
 ) : (
 <div className="w-full h-full flex items-center justify-center text-blue-600 bg-blue-50">
 <BookOpen className="w-5 h-5" />
 </div>
 )}
 </div>
 <div>
 <p className="text-sm font-bold text-gray-900">{post.title}</p>
 <p className="text-xs text-gray-500">/{post.slug}</p>
 </div>
 </td>
 <td className="px-6 py-4 whitespace-nowrap">
 <span className="px-3 py-1 bg-gray-100 text-gray-700 text-xs font-medium rounded-full">
 {post.category?.name || t('Χωρίς κατηγορία', 'Uncategorized')}
 </span>
 </td>
 <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
 {new Date(post.createdAt).toLocaleDateString()}
 </td>
 <td className="px-6 py-4 whitespace-nowrap">
 {post.isPublished ? (
 <span className="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-green-100 text-green-800">
 {t('Δημοσιευμένο', 'Published')}
 </span>
 ) : (
 <span className="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-yellow-100 text-yellow-800">
 {t('Πρόχειρο', 'Draft')}
 </span>
 )}
 </td>
 <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
 <div className="flex items-center justify-end gap-3 transition-opacity">
 <button
 title={t('Επεξεργασία άρθρου', 'Edit Post')}
 onClick={() => handleEditPost(post)}
 className="text-gray-400 hover:text-blue-600 transition-colors"
 >
 <PenTool className="w-5 h-5" />
 </button>
 <button
 title={t('Εναλλαγή ορατότητας', 'Toggle Visibility')}
 onClick={() => dispatch(toggleBlogPostStatus(post))}
 className="text-gray-400 hover:text-blue-600 transition-colors"
 >
 {post.isPublished ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
 </button>
 <button
 title={t('Διαγραφή άρθρου', 'Delete Post')}
 onClick={() => dispatch(deleteBlogPost(post.id))}
 className="text-gray-400 hover:text-red-600 transition-colors"
 >
 <Trash2 className="w-5 h-5" />
 </button>
 </div>
 </td>
 </tr>
 ))}

 {(!blogPosts || blogPosts.length === 0) && !isLoading && (
 <tr>
 <td colSpan={5} className="py-20 text-center">
 <div className="flex flex-col items-center justify-center text-gray-400">
 <PenTool className="w-12 h-12 mb-4 opacity-50 text-gray-300" />
 <h3 className="text-lg font-bold text-gray-800 mb-1">{t('Η λίστα περιεχομένου είναι κενή', 'Content List Empty')}</h3>
 <p className="text-sm">{t('Δεν έχουν δημιουργηθεί άρθρα προς το παρόν.', 'No dynamic articles are currently created.')}</p>
 </div>
 </td>
 </tr>
 )}
 </tbody>
 </table>
 </div>
 </div>

 {/* Manage Categories Modal (rename / delete) */}
 {showManageCategories && (
 <div className="fixed inset-0 bg-black/50 z-[9000] flex items-center justify-center p-4">
 <div className="bg-white rounded-xl shadow-xl max-w-xl w-full p-6 max-h-[90vh] overflow-y-auto">
 <div className="flex items-start justify-between gap-4 mb-4">
 <div>
 <h3 className="text-lg font-bold text-gray-900">{t('Κατηγορίες', 'Categories')}</h3>
 <p className="text-sm text-gray-500 mt-1">
 {t('Μετονομάστε ή διαγράψτε κατηγορίες άρθρων. Οι κατηγορίες χωρίς δημοσιευμένα άρθρα δεν εμφανίζονται στη δημόσια σελίδα.', 'Rename or delete article categories. Categories without published articles are not shown on the public page.')}
 </p>
 </div>
 <button
 onClick={() => setShowManageCategories(false)}
 title={t('Κλείσιμο', 'Close')}
 className="text-gray-400 hover:text-gray-700 transition-colors"
 >
 <X className="w-5 h-5" />
 </button>
 </div>

 {(!blogCategories || blogCategories.length === 0) ? (
 <p className="py-8 text-center text-sm text-gray-500">{t('Δεν υπάρχουν κατηγορίες.', 'There are no categories yet.')}</p>
 ) : (
 <ul className="divide-y divide-gray-100 border border-gray-100 rounded-lg">
 {blogCategories.map((c: any) => {
 const count = categoryPostCount(c);
 const isRenaming = renamingCategoryId === c.id;
 const isDeleting = deletingCategory?.id === c.id;
 const otherCategories = blogCategories.filter((o: any) => o.id !== c.id);
 return (
 <li key={c.id} className="px-4 py-3">
 <div className="flex items-center gap-3">
 {isRenaming ? (
 <>
 <input
 type="text"
 autoFocus
 className="flex-1 min-w-0 border border-gray-300 rounded-lg px-3 py-1.5 text-sm outline-none focus:ring-2 focus:ring-blue-500"
 value={renameValue}
 onChange={(e) => setRenameValue(e.target.value)}
 onKeyDown={(e) => {
 if (e.key === 'Enter') handleRenameCategory(c);
 if (e.key === 'Escape') setRenamingCategoryId(null);
 }}
 />
 <button
 title={t('Αποθήκευση', 'Save')}
 disabled={categoryBusy || !renameValue.trim()}
 onClick={() => handleRenameCategory(c)}
 className="text-green-600 hover:text-green-700 disabled:opacity-40 transition-colors"
 >
 <Check className="w-5 h-5" />
 </button>
 <button
 title={t('Ακύρωση', 'Cancel')}
 onClick={() => setRenamingCategoryId(null)}
 className="text-gray-400 hover:text-gray-700 transition-colors"
 >
 <X className="w-5 h-5" />
 </button>
 </>
 ) : (
 <>
 <div className="flex-1 min-w-0">
 <p className="text-sm font-bold text-gray-900 truncate">{c.name}</p>
 <p className="text-xs text-gray-500">
 {count === 0
 ? t('Κενή - κανένα άρθρο', 'Empty - no articles')
 : count === 1
 ? t('1 άρθρο', '1 article')
 : t(`${count} άρθρα`, `${count} articles`)}
 </p>
 </div>
 <button
 title={t('Μετονομασία', 'Rename')}
 disabled={categoryBusy}
 onClick={() => startRenameCategory(c)}
 className="text-gray-400 hover:text-blue-600 disabled:opacity-40 transition-colors"
 >
 <Pencil className="w-5 h-5" />
 </button>
 <button
 title={count > 0
 ? t('Η κατηγορία έχει άρθρα - θα σας ζητηθεί να τα μεταφέρετε', 'This category has articles - you will be asked to move them')
 : t('Διαγραφή κατηγορίας', 'Delete category')}
 disabled={categoryBusy}
 onClick={() => handleDeleteCategory(c)}
 className="text-gray-400 hover:text-red-600 disabled:opacity-40 transition-colors"
 >
 <Trash2 className="w-5 h-5" />
 </button>
 </>
 )}
 </div>

 {isDeleting && (
 <div className="mt-3 rounded-lg border border-red-100 bg-red-50 p-3">
 <p className="text-sm text-red-800">
 {t(
 `Η κατηγορία «${c.name}» έχει ${count} ${count === 1 ? 'άρθρο' : 'άρθρα'} και δεν μπορεί να διαγραφεί όπως είναι. Επιλέξτε σε ποια κατηγορία θα μεταφερθούν.`,
 `The category "${c.name}" has ${count} ${count === 1 ? 'article' : 'articles'} and cannot be deleted as it is. Choose the category to move them to.`,
 )}
 </p>
 {otherCategories.length === 0 ? (
 <p className="text-xs text-red-700 mt-2">
 {t('Δεν υπάρχει άλλη κατηγορία. Δημιουργήστε πρώτα μία ή διαγράψτε τα άρθρα.', 'There is no other category. Create one first or delete the articles.')}
 </p>
 ) : (
 <select
 className="mt-2 w-full border border-gray-300 rounded-lg px-3 py-1.5 text-sm outline-none focus:ring-2 focus:ring-blue-500 bg-white"
 value={moveToCategoryId}
 onChange={(e) => setMoveToCategoryId(e.target.value)}
 >
 <option value="">{t('Μεταφορά άρθρων σε...', 'Move articles to...')}</option>
 {otherCategories.map((o: any) => (
 <option key={o.id} value={o.id}>{o.name}</option>
 ))}
 </select>
 )}
 <div className="flex justify-end gap-2 mt-3">
 <button
 onClick={() => setDeletingCategory(null)}
 className="px-3 py-1.5 text-sm text-gray-600 hover:bg-white rounded-lg transition-colors"
 >
 {t('Ακύρωση', 'Cancel')}
 </button>
 <button
 disabled={categoryBusy || !moveToCategoryId}
 onClick={() => deleteCategoryRequest(c, moveToCategoryId)}
 className="px-3 py-1.5 text-sm font-bold bg-red-600 text-white rounded-lg hover:bg-red-700 disabled:opacity-50 transition-colors"
 >
 {t('Μεταφορά & διαγραφή', 'Move & delete')}
 </button>
 </div>
 </div>
 )}
 </li>
 );
 })}
 </ul>
 )}

 <div className="flex justify-between gap-3 mt-6">
 <button
 onClick={() => setShowCategoryModal(true)}
 className="flex items-center gap-2 px-4 py-2 border border-gray-300 text-gray-700 font-bold rounded-lg hover:bg-gray-50 transition-colors"
 >
 <Plus className="w-4 h-4" /> {t('Νέα κατηγορία', 'New Category')}
 </button>
 <button onClick={() => setShowManageCategories(false)} className="px-4 py-2 bg-[#0B1120] text-white rounded-lg hover:bg-gray-800 transition-colors">{t('Κλείσιμο', 'Close')}</button>
 </div>
 </div>
 </div>
 )}

 {/* Category Modal */}
 {showCategoryModal && (
 <div className="fixed inset-0 bg-black/50 z-[10000] flex items-center justify-center p-4">
 <div className="bg-white rounded-xl shadow-xl max-w-sm w-full p-6">
 <h3 className="text-lg font-bold text-gray-900 mb-4">{t('Νέα κατηγορία', 'New Category')}</h3>
 <div className="mb-4">
 <label className="block text-sm font-medium text-gray-700 mb-1">{t('Όνομα κατηγορίας', 'Category Name')}</label>
 <input
 type="text"
 className="w-full border border-gray-300 rounded-lg px-4 py-2 outline-none focus:ring-2 focus:ring-blue-500"
 placeholder={t('π.χ. Fillers, Περιποίηση δέρματος...', 'e.g. Fillers, Skincare...')}
 value={catName}
 onChange={(e) => setCatName(e.target.value)}
 />
 </div>
 <div className="flex justify-end gap-3 mt-6">
 <button onClick={() => setShowCategoryModal(false)} className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-lg transition-colors">{t('Ακύρωση', 'Cancel')}</button>
 <button onClick={handleSaveCategory} className="px-4 py-2 bg-[#0B1120] text-white rounded-lg hover:bg-gray-800 transition-colors">{t('Αποθήκευση', 'Save')}</button>
 </div>
 </div>
 </div>
 )}

 {/* Post Modal */}
 {showPostModal && (
 <div className="fixed inset-0 bg-black/50 z-[10000] flex items-center justify-center p-4">
 <div className="bg-white rounded-xl shadow-xl max-w-2xl w-full p-6 max-h-[90vh] overflow-y-auto">
 <h3 className="text-lg font-bold text-gray-900 mb-4">{editingPostId ? t('Επεξεργασία άρθρου', 'Edit Article') : t('Νέο άρθρο', 'New Article')}</h3>
 <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
 <div>
 <label className="block text-sm font-medium text-gray-700 mb-1">{t('Τίτλος', 'Title')}</label>
 <input
 type="text"
 className="w-full border border-gray-300 rounded-lg px-4 py-2 outline-none focus:ring-2 focus:ring-blue-500"
 placeholder={t('Τίτλος άρθρου...', 'Article title...')}
 value={postTitle}
 onChange={(e) => setPostTitle(e.target.value)}
 />
 </div>
 <div>
 <label className="block text-sm font-medium text-gray-700 mb-1">Slug URL</label>
 <input
 type="text"
 className="w-full border border-gray-300 rounded-lg px-4 py-2 outline-none focus:ring-2 focus:ring-blue-500 font-mono text-sm"
 placeholder="your-custom-slug"
 value={postSlug}
 onChange={(e) => setPostSlug(e.target.value)}
 />
 </div>
 </div>

 <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
 <div>
 <label className="block text-sm font-medium text-gray-700 mb-1">{t('Κατηγορία', 'Category')}</label>
 <select
 className="w-full border border-gray-300 rounded-lg px-4 py-2 outline-none focus:ring-2 focus:ring-blue-500"
 value={postCategory}
 onChange={(e) => setPostCategory(e.target.value)}
 >
 {(!blogCategories || blogCategories.length === 0) ? (
 <option value="" disabled>{t('Δεν βρέθηκαν κατηγορίες - Δημιουργήστε πρώτα μία!', 'No categories found - Create one first!')}</option>
 ) : (
 <>
 <option value="">{t('Επιλέξτε κατηγορία', 'Select a category')}</option>
 {blogCategories.map((c: any) => (
 <option key={c.id} value={c.id}>{c.name}</option>
 ))}
 </>
 )}
 </select>
 </div>
 <div>
 <label className="block text-sm font-medium text-gray-700 mb-1">{t('Συντάκτης', 'Author')}</label>
 <select
 className="w-full border border-gray-300 rounded-lg px-4 py-2 outline-none focus:ring-2 focus:ring-blue-500"
 value={postAuthorId}
 onChange={(e) => setPostAuthorId(e.target.value)}
 >
 <option value="">{t('Επιλέξτε συντάκτη', 'Select an Author')}</option>
 {users?.map((u: any) => (
 <option key={u.id} value={u.id}>{u.firstName} {u.lastName}</option>
 ))}
 </select>
 </div>
 </div>

 <div className="mb-4">
 <ImageUpload
 label={t('Εικόνα εξωφύλλου', 'Cover Image')}
 value={postImageUrl}
 onChange={(url) => setPostImageUrl(url)}
 />
 </div>

 <div className="mb-4">
 <label className="block text-sm font-medium text-gray-700 mb-1">{t('Προγραμματισμός δημοσίευσης (προαιρετικό)', 'Schedule Publication (Optional)')}</label>
 <input
 type="datetime-local"
 className="w-full border border-gray-300 rounded-lg px-4 py-2 outline-none focus:ring-2 focus:ring-blue-500"
 value={postScheduledAt}
 onChange={(e) => setPostScheduledAt(e.target.value)}
 />
 </div>

 <div className="mb-4">
 <label className="block text-sm font-medium text-gray-700 mb-1">{t('Περιεχόμενο (Markdown / HTML)', 'Content (Markdown / HTML)')}</label>
 <textarea
 rows={8}
 className="w-full border border-gray-300 rounded-lg px-4 py-2 outline-none focus:ring-2 focus:ring-blue-500 font-mono text-sm leading-relaxed"
 placeholder={t('Γράψτε το περιεχόμενο εδώ...', 'Write the content here...')}
 value={postContent}
 onChange={(e) => setPostContent(e.target.value)}
 />
 </div>
 <div className="flex justify-end gap-3 mt-6">
 <button onClick={() => setShowPostModal(false)} className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-lg transition-colors">{t('Ακύρωση', 'Cancel')}</button>
 <button onClick={handleSavePost} disabled={!postTitle || !postCategory || !postContent} className="px-4 py-2 bg-[#CBFF38] text-[#0B1120] font-bold rounded-lg hover:bg-[#A3D900] transition-colors disabled:opacity-50">{editingPostId ? t('Αποθήκευση αλλαγών', 'Save Changes') : t('Αποθήκευση ως πρόχειρο', 'Save as Draft')}</button>
 </div>
 </div>
 </div>
 )}
 </div>
 );
};
