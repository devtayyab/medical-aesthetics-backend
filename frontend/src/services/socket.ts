import { io, Socket } from 'socket.io-client';
import { ENV } from '@/config/env';

class SocketService {
  private socket: Socket | null = null;
  private namespaces: Map<string, Socket> = new Map();
  // Persist listeners on the default socket so they survive reconnects.
  private listeners: Array<{ event: string; callback: (...args: any[]) => void }> = [];

  connectNamespace(token: string | null, namespace: string): Socket {
    const existing = this.namespaces.get(namespace);
    if (existing) {
      existing.disconnect();
      this.namespaces.delete(namespace);
    }

    const nsSocket = io(`${ENV.SOCKET_URL}${namespace}`, {
      // Browsers authenticate with the httpOnly cookie; a token is only passed by native shells.
      ...(token ? { auth: { token } } : {}),
      withCredentials: true,
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1500,
    });

    nsSocket.on('connect', () => {
      console.log(`Connected to socket namespace: ${namespace}`);
    });

    nsSocket.on('connect_error', (error) => {
      console.error(`Socket connection error (${namespace}):`, error);
    });

    this.namespaces.set(namespace, nsSocket);
    return nsSocket;
  }

  disconnectNamespace(namespace: string): void {
    const existing = this.namespaces.get(namespace);
    if (existing) {
      existing.disconnect();
      this.namespaces.delete(namespace);
    }
  }

  getNamespaceSocket(namespace: string): Socket | null {
    return this.namespaces.get(namespace) || null;
  }

  connect(token: string | null, namespace: string) {
    if (this.socket) {
      this.socket.disconnect();
    }

    this.socket = io(`${ENV.SOCKET_URL}${namespace}`, {
      // Browsers authenticate with the httpOnly cookie; a token is only passed by native shells.
      ...(token ? { auth: { token } } : {}),
      withCredentials: true,
      transports: ['websocket', 'polling'],
      reconnection: true,
    });

    this.socket.on('connect', () => {
      console.log(`Connected to socket namespace: ${namespace}`);
    });

    this.socket.on('connect_error', (error) => {
      console.error(`Socket connection error (${namespace}):`, error);
    });

    // Re-attach all previously registered listeners to the new socket instance.
    this.listeners.forEach(({ event, callback }) => this.socket!.on(event, callback));

    return this.socket;
  }

  disconnect() {
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }
    // Keep `listeners` so a later reconnect re-subscribes them automatically.
  }

  getSocket() {
    return this.socket;
  }

  on(event: string, callback: (...args: any[]) => void) {
    this.listeners.push({ event, callback });
    if (this.socket) {
      this.socket.on(event, callback);
    }
  }

  off(event: string, callback?: (...args: any[]) => void) {
    this.listeners = this.listeners.filter(
      (l) => !(l.event === event && (!callback || l.callback === callback)),
    );
    if (this.socket) {
      this.socket.off(event, callback);
    }
  }

  emit(event: string, data: any) {
    if (this.socket) {
      this.socket.emit(event, data);
    }
  }
}

export const socketService = new SocketService();
