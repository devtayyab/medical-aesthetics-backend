import { createSlice, createAsyncThunk, Reducer, PayloadAction } from '@reduxjs/toolkit';
import { notificationsAPI } from '@/services/api';
import type { Notification } from '@/types';

export interface NotificationsState {
 notifications: Notification[];
 unreadCount: number;
 /** True only while the LIST is being fetched or "mark all read" is running. */
 isLoading: boolean;
 /** True once the list request has finished at least once (success or failure). */
 hasLoaded: boolean;
 error: string | null;
}

const initialState: NotificationsState = {
 notifications: [],
 unreadCount: 0,
 isLoading: false,
 hasLoaded: false,
 error: null,
};

// The API client has no timeout: a request that never answers would otherwise leave the
// bell "loading" forever. After this long the fetch is treated as failed.
const FETCH_TIMEOUT_MS = 15000;

function withTimeout<T>(promise: Promise<T>, ms = FETCH_TIMEOUT_MS): Promise<T> {
 return new Promise<T>((resolve, reject) => {
 const timer = setTimeout(() => reject(new Error('Request timed out')), ms);
 promise.then(
 (value) => { clearTimeout(timer); resolve(value); },
 (err) => { clearTimeout(timer); reject(err); },
 );
 });
}

/** The list endpoint answers with an array; tolerate a wrapped shape ({ data | items | notifications }). */
function toNotificationList(payload: any): Notification[] {
 if (Array.isArray(payload)) return payload;
 if (Array.isArray(payload?.data)) return payload.data;
 if (Array.isArray(payload?.items)) return payload.items;
 if (Array.isArray(payload?.notifications)) return payload.notifications;
 return [];
}

export const fetchNotifications = createAsyncThunk(
 'notifications/fetch',
 async (limit?: number) => {
 const response = await withTimeout(notificationsAPI.getNotifications(limit));
 return response.data;
 }
);

export const fetchUnreadCount = createAsyncThunk(
 'notifications/fetchUnreadCount',
 async () => {
 const response = await notificationsAPI.getUnreadCount();
 return response.data;
 }
);

export const markAsRead = createAsyncThunk(
 'notifications/markAsRead',
 async (id: string) => {
 await notificationsAPI.markAsRead(id);
 return id;
 }
);

export const markAllAsRead = createAsyncThunk(
 'notifications/markAllAsRead',
 async (_, { dispatch }) => {
 await withTimeout(notificationsAPI.markAllAsRead());
 dispatch(fetchUnreadCount());
 }
);

const notificationsSlice = createSlice({
 name: 'notifications',
 initialState,
 reducers: {
 clearError: (state) => {
 state.error = null;
 },
 // Live notification (FCM foreground / socket). Ignored if already listed, so the same
 // notification never shows twice.
 addNotification: (state, action: PayloadAction<Notification>) => {
 const incoming = action.payload;
 if (!incoming?.id || state.notifications.some(n => n.id === incoming.id)) return;
 state.notifications = [incoming, ...state.notifications];
 if (!incoming.isRead) state.unreadCount += 1;
 },
 setUnreadCount: (state, action: PayloadAction<number>) => {
 const next = Number(action.payload);
 if (Number.isFinite(next) && next >= 0) {
 state.unreadCount = next;
 }
 },
 },
 extraReducers: (builder) => {
 builder
 // Fetch notifications
 .addCase(fetchNotifications.pending, (state) => {
 state.isLoading = true;
 state.error = null;
 })
 .addCase(fetchNotifications.fulfilled, (state, action) => {
 state.isLoading = false;
 state.hasLoaded = true;
 state.error = null;
 // De-duplicate by id (a notification must never be listed twice)
 const seen = new Set<string>();
 state.notifications = toNotificationList(action.payload).filter((n: Notification) => {
 if (!n?.id || seen.has(n.id)) return false;
 seen.add(n.id);
 return true;
 });
 })
 .addCase(fetchNotifications.rejected, (state, action) => {
 state.isLoading = false;
 state.hasLoaded = true;
 state.error = action.error?.message || 'Failed to load notifications';
 })
 // Fetch unread count
 .addCase(fetchUnreadCount.fulfilled, (state, action) => {
 const count = Number(action.payload?.count);
 if (Number.isFinite(count) && count >= 0) state.unreadCount = count;
 })
 // Mark as read
 .addCase(markAsRead.fulfilled, (state, action) => {
 const notificationId = action.payload;
 const notification = state.notifications.find(n => n.id === notificationId);
 if (notification && !notification.isRead) {
 notification.isRead = true;
 notification.readAt = new Date().toISOString();
 state.unreadCount = Math.max(0, state.unreadCount - 1);
 }
 })
 .addCase(markAllAsRead.pending, (state) => {
 state.isLoading = true;
 // Optimistic update: mark all as read immediately
 state.notifications = state.notifications.map(n => ({
 ...n,
 isRead: true,
 readAt: new Date().toISOString()
 }));
 state.unreadCount = 0;
 })
 .addCase(markAllAsRead.fulfilled, (state) => {
 state.isLoading = false;
 })
 .addCase(markAllAsRead.rejected, (state) => {
 state.isLoading = false;
 // Optional: revert optimistic update if needed, but for"read all" it's usually fine to keep it
 });
 // No catch-all pending/fulfilled matchers here: the 30-second unread-count poll and single
 // "mark as read" calls must not flip isLoading, or any screen reading it flickers / sticks.
 },
});

export const { clearError, addNotification, setUnreadCount } = notificationsSlice.actions;
const notificationsReducer: Reducer<NotificationsState> = notificationsSlice.reducer;
export default notificationsReducer;
