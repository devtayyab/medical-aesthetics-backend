import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In, Like, MoreThan } from 'typeorm';
import { Conversation } from './entities/conversation.entity';
import { Message } from './entities/message.entity';
import { ConversationParticipant } from './entities/conversation-participant.entity';
import { User } from '../users/entities/user.entity';
import { CreateConversationDto, SendMessageDto } from './dto/messages.dto';
import { MessagesGateway } from './gateways/messages.gateway';
import { stripUserPersonalData } from '../../common/utils/privacy.util';
import { EventEmitter2 } from '@nestjs/event-emitter';

/** A new chat message for someone who does not have the site / app open (bell + push). */
export const CHAT_MESSAGE_NOTIFY_EVENT = 'chat.message.notify';
/** One reminder per conversation and person in this time, however many messages arrive. */
const CHAT_NOTIFY_GAP_MS = 2 * 60 * 1000;

@Injectable()
export class MessagesService {
    constructor(
        @InjectRepository(Conversation)
        private conversationRepo: Repository<Conversation>,
        @InjectRepository(Message)
        private messageRepo: Repository<Message>,
        @InjectRepository(ConversationParticipant)
        private participantRepo: Repository<ConversationParticipant>,
        @InjectRepository(User)
        private userRepo: Repository<User>,
        private readonly gateway: MessagesGateway,
        private readonly eventEmitter: EventEmitter2,
    ) { }

    private readonly lastChatNotifyAt = new Map<string, number>();

    /** Marks the conversation read for this user and tells the other side (the "read" ticks). */
    async markConversationRead(userId: string, conversationId: string) {
        const lastReadAt = new Date();
        const result = await this.participantRepo.update({ userId, conversationId }, { lastReadAt });
        if (!result.affected) throw new NotFoundException('Conversation not found or access denied');
        const participants = await this.participantRepo.find({ where: { conversationId }, select: ['userId'] });
        this.gateway.notifyParticipants(
            participants.map((p) => p.userId),
            'conversation-read',
            { conversationId, userId, lastReadAt: lastReadAt.toISOString() },
        );
        return { conversationId, lastReadAt };
    }

    async createConversation(userId: string, dto: CreateConversationDto) {
        const participantIds = [...new Set([...dto.participantIds, userId])];

        if (participantIds.length < 2) {
            throw new BadRequestException('Conversations must have at least 2 participants');
        }

        // If not group, check if a 1-on-1 conversation already exists
        if (!dto.isGroup && participantIds.length === 2) {
            const existing = await this.conversationRepo
                .createQueryBuilder('c')
                .innerJoinAndSelect('c.participants', 'p')
                .innerJoinAndSelect('p.user', 'u')
                .where('c.isGroup = :isGroup', { isGroup: false })
                .andWhere('c.id IN (SELECT "conversationId" FROM conversation_participants WHERE "userId" = :u1)', { u1: participantIds[0] })
                .andWhere('c.id IN (SELECT "conversationId" FROM conversation_participants WHERE "userId" = :u2)', { u2: participantIds[1] })
                .getOne();

            if (existing) return existing;
        }

        const conversation = this.conversationRepo.create({
            title: dto.title,
            isGroup: !!dto.isGroup,
        });

        const savedConversation = await this.conversationRepo.save(conversation);

        const participants = participantIds.map((pid) =>
            this.participantRepo.create({
                conversationId: savedConversation.id,
                userId: pid,
            }),
        );

        await this.participantRepo.save(participants);

        const result = await this.conversationRepo.findOne({
            where: { id: savedConversation.id },
            relations: ['participants', 'participants.user'],
        });

        // Notify participants about new conversation
        // Socket payloads skip the HTTP serializer (@Exclude), so user rows would go out with
        // password hashes and tokens; send them without personal or credential fields.
        this.gateway.notifyParticipants(participantIds, 'new-conversation', result && {
            ...result,
            createdById: userId,
            participants: (result.participants || []).map((p) => ({ ...p, user: stripUserPersonalData(p.user) })),
        });

        return result;
    }

    async sendMessage(userId: string, conversationId: string, dto: SendMessageDto) {
        const participants = await this.participantRepo.find({
            where: { conversationId },
        });

        if (!participants.find((p) => p.userId === userId)) {
            throw new NotFoundException('Conversation not found or access denied');
        }

        const message = this.messageRepo.create({
            conversationId,
            senderId: userId,
            content: dto.content,
            type: dto.type || 'text',
            metadata: dto.metadata,
        });

        const savedMessage = await this.messageRepo.save(message);

        await this.conversationRepo.update(conversationId, {
            lastMessageId: savedMessage.id,
            updatedAt: new Date(),
        });

        const fullMessage = await this.messageRepo.findOne({
            where: { id: savedMessage.id },
            relations: ['sender'],
        });

        // Notify all participants
        const participantIds = participants.map((p) => p.userId);
        this.gateway.notifyParticipants(participantIds, 'new-message', fullMessage && {
            ...fullMessage,
            sender: stripUserPersonalData(fullMessage.sender),
        });

        // Whoever does not have the site / app open gets a notification (bell + push with sound).
        try {
            const now = Date.now();
            const offline = participantIds.filter((pid) => {
                if (pid === userId || this.gateway.isOnline(pid)) return false;
                const key = `${conversationId}:${pid}`;
                if (now - (this.lastChatNotifyAt.get(key) || 0) < CHAT_NOTIFY_GAP_MS) return false;
                this.lastChatNotifyAt.set(key, now);
                return true;
            });
            if (offline.length) {
                const senderName = `${fullMessage?.sender?.firstName || ''} ${fullMessage?.sender?.lastName || ''}`.trim();
                this.eventEmitter.emit(CHAT_MESSAGE_NOTIFY_EVENT, {
                    recipientIds: offline,
                    senderName,
                    preview: String(dto.content || '').slice(0, 140),
                    conversationId,
                });
            }
        } catch {
            // The message itself is already saved and delivered.
        }

        return fullMessage;
    }

    async getConversations(userId: string) {
        const conversations = await this.conversationRepo
            .createQueryBuilder('c')
            .innerJoinAndSelect('c.participants', 'p')
            .innerJoinAndSelect('p.user', 'u')
            .leftJoinAndSelect('c.lastMessage', 'lm')
            .leftJoinAndSelect('lm.sender', 's')
            .where('EXISTS (SELECT 1 FROM conversation_participants cp WHERE cp."conversationId" = c.id AND cp."userId" = :userId)', { userId })
            .orderBy('c.updatedAt', 'DESC')
            .getMany();

        return Promise.all(
            conversations.map(async (c) => {
                const userParticipant = c.participants.find((p) => p.userId === userId);
                const lastReadAt = userParticipant?.lastReadAt || new Date(0); // If never read, all messages are unread (or since join?)

                // More accurate: count messages created after lastReadAt
                const unreadCount = await this.messageRepo.count({
                    where: {
                        conversationId: c.id,
                        createdAt: MoreThan(lastReadAt),
                    },
                });

                return { ...c, unreadCount };
            })
        );
    }

    async getMessages(userId: string, conversationId: string, limit = 50, offset = 0) {
        const participant = await this.participantRepo.findOne({
            where: { userId, conversationId },
        });

        if (!participant) {
            throw new NotFoundException('Conversation not found or access denied');
        }

        const messages = await this.messageRepo.find({
            where: { conversationId },
            order: { createdAt: 'DESC' },
            take: limit,
            skip: offset,
            relations: ['sender'],
        });

        // Mark as read (and tell the other side)
        await this.markConversationRead(userId, conversationId);

        return messages.reverse();
    }

    async searchConversations(userId: string, query: string) {
        return this.conversationRepo
            .createQueryBuilder('c')
            .innerJoinAndSelect('c.participants', 'p')
            .innerJoinAndSelect('p.user', 'u')
            .leftJoinAndSelect('c.lastMessage', 'lm')
            .where('EXISTS (SELECT 1 FROM conversation_participants cp WHERE cp."conversationId" = c.id AND cp."userId" = :userId)', { userId })
            // Matched through a sub-query, not on the joined rows: filtering the join itself returned
            // each conversation with only the matching participant, so the other names went missing.
            .andWhere(
                `(c.title ILIKE :q OR EXISTS (
                    SELECT 1 FROM conversation_participants sp
                    JOIN users su ON su.id = sp."userId"
                    WHERE sp."conversationId" = c.id AND sp."userId" <> :userId
                      AND (su."firstName" ILIKE :q OR su."lastName" ILIKE :q
                           OR CONCAT(su."firstName", ' ', su."lastName") ILIKE :q OR su."email" ILIKE :q)
                ))`,
                { q: `%${String(query || '').trim()}%` },
            )
            .orderBy('c.updatedAt', 'DESC')
            .getMany();
    }

    /**
     * Read-only inbox: messages other people sent to this user in their conversations, plus
     * announcements (broadcasts / clinic messages) stored as notifications. Newest first.
     */
    async getInbox(userId: string, limit = 100) {
        const messages = await this.messageRepo
            .createQueryBuilder('m')
            .leftJoinAndSelect('m.sender', 'sender')
            .where('m."conversationId" IN (SELECT "conversationId" FROM conversation_participants WHERE "userId" = :userId)', { userId })
            .andWhere('m."senderId" <> :userId', { userId })
            .orderBy('m.createdAt', 'DESC')
            .take(limit)
            .getMany();

        let announcements: any[] = [];
        try {
            announcements = await this.messageRepo.manager.query(
                `SELECT id, title, message, "createdAt", "isRead" FROM notifications
                 WHERE "recipientId" = $1 AND type = 'push' AND (data::jsonb ->> 'category') = 'message'
                 ORDER BY "createdAt" DESC LIMIT $2`,
                [userId, limit],
            );
        } catch {
            announcements = [];
        }

        const items = [
            ...messages.map((m) => ({
                id: m.id,
                source: 'conversation' as const,
                conversationId: m.conversationId,
                from: `${m.sender?.firstName || ''} ${m.sender?.lastName || ''}`.trim() || 'Beauty Doctors',
                title: null as string | null,
                content: m.content,
                createdAt: m.createdAt,
            })),
            ...announcements.map((n) => ({
                id: n.id,
                source: 'announcement' as const,
                conversationId: null as string | null,
                from: 'Beauty Doctors',
                title: n.title,
                content: n.message,
                createdAt: n.createdAt,
            })),
        ];
        items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        return items.slice(0, limit);
    }
}
