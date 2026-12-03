import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
  ConnectedSocket,
  MessageBody,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { Logger, UseGuards, Inject, forwardRef } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { resolveJwtSecret } from '../../../common/utils/jwt-secret.util';
import { ACCESS_COOKIE, readCookie } from '../../auth/auth-cookies';
import { socketHandshakeToken } from '../../../common/utils/allowed-origins';

// NOTE: same fallback chain as JwtStrategy (testing phase); remove the hardcoded fallback before production.
// Read at connect time: .env is loaded by ConfigModule after this file is imported.
const accessSecret = () => resolveJwtSecret('JWT_ACCESS_SECRET', 'JWT_SECRET');
import { NotificationsService } from '../notifications.service';

interface AuthenticatedSocket extends Socket {
  userId?: string;
}

@WebSocketGateway({
  cors: {
    origin: '*',
  },
  namespace: '/notifications',
})
export class NotificationsGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(NotificationsGateway.name);
  private connectedClients: Map<string, Set<string>> = new Map(); // userId -> Set<socketId>

  constructor(
    private jwtService: JwtService,
    @Inject(forwardRef(() => NotificationsService))
    private notificationsService: NotificationsService,
  ) {}

  async handleConnection(client: AuthenticatedSocket) {
    try {
      // Extract token from auth or query
      // Browsers authenticate with the httpOnly access cookie; native clients pass the token.
            const token = socketHandshakeToken(client.handshake as any, readCookie, ACCESS_COOKIE);
      
      if (!token) {
        this.logger.warn(`Client ${client.id} disconnected: No token provided`);
        client.disconnect();
        return;
      }

      // Verify JWT token
      // Same secret the access tokens are signed with (this module's JwtModule has none).
      const payload = await this.jwtService.verifyAsync(token as string, { secret: accessSecret() });
      // Only access tokens: login-challenge (password step only), reset, verification and
      // refresh tokens can share the secret and must never open a session.
      if (!payload?.sub || payload.purpose || payload.type === 'refresh') {
        client.disconnect();
        return;
      }
      client.userId = payload.sub;
      
      // Store connection (multi-tab safe: keep a set of socket ids per user)
      const userSockets = this.connectedClients.get(client.userId) || new Set<string>();
      userSockets.add(client.id);
      this.connectedClients.set(client.userId, userSockets);
      
      // Join user-specific room
      await client.join(`user:${client.userId}`);
      
      // Send current unread count
      const unreadCount = await this.notificationsService.getUnreadCount(client.userId);
      client.emit('unread-count', { count: unreadCount });

      this.logger.log(`Client ${client.id} connected as user ${client.userId}`);
    } catch (error) {
      this.logger.error(`Connection error for client ${client.id}:`, error.message);
      client.disconnect();
    }
  }

  async handleDisconnect(client: AuthenticatedSocket) {
    if (client.userId) {
      const userSockets = this.connectedClients.get(client.userId);
      if (userSockets) {
        userSockets.delete(client.id);
        if (userSockets.size === 0) {
          this.connectedClients.delete(client.userId);
        }
      }
      this.logger.log(`Client ${client.id} disconnected (user ${client.userId})`);
    }
  }

  @SubscribeMessage('mark-read')
  async handleMarkRead(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() data: { notificationId: string },
  ) {
    if (!client.userId) return;

    await this.notificationsService.markAsRead(data.notificationId, client.userId);
    
    // Update unread count
    const unreadCount = await this.notificationsService.getUnreadCount(client.userId);
    client.emit('unread-count', { count: unreadCount });
  }

  // Method to send notification to specific user
  async sendToUser(userId: string, notification: any) {
    const userSockets = this.connectedClients.get(userId);
    if (userSockets && userSockets.size > 0 && this.server) {
      this.server.to(`user:${userId}`).emit('notification', notification);
      
      // Update unread count
      const unreadCount = await this.notificationsService.getUnreadCount(userId);
      this.server.to(`user:${userId}`).emit('unread-count', { count: unreadCount });
    }
  }

  // Method to send unread count update
  async updateUnreadCount(userId: string) {
    const unreadCount = await this.notificationsService.getUnreadCount(userId);
    this.server.to(`user:${userId}`).emit('unread-count', { count: unreadCount });
  }
}
