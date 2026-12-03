import { Injectable, Logger } from '@nestjs/common';
import * as admin from 'firebase-admin';

@Injectable()
export class FirebaseService {
  private readonly logger = new Logger(FirebaseService.name);

  constructor() {
    // Initialize Firebase Admin SDK
    if (!admin.apps.length) {
      const serviceAccount = {
        // Add your Firebase service account credentials here
        // In production, use environment variables
        projectId: process.env.FIREBASE_PROJECT_ID,
        clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
        privateKey: process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n'),
      };

      try {
        admin.initializeApp({
          credential: admin.credential.cert(serviceAccount as admin.ServiceAccount),
        });
      } catch (error) {
        this.logger.warn('Firebase initialization skipped - credentials not provided');
      }
    }
  }

  static toStringMap(data?: any): Record<string, string> {
    const out: Record<string, string> = {};
    if (!data || typeof data !== 'object') return out;
    for (const [key, value] of Object.entries(data)) {
      if (value === undefined || value === null) continue;
      out[key] = typeof value === 'string' ? value : JSON.stringify(value);
    }
    return out;
  }

  async sendPushNotification(
    token: string,
    title: string,
    message: string,
    data?: any,
  ): Promise<string> {
    try {
      if (!admin.apps.length) {
        this.logger.warn('Firebase not initialized - push notification not sent');
        return 'firebase-not-initialized';
      }

      // Tapping the push opens the page it is about (e.g. the appointment); FCM needs an
      // absolute https URL here, a relative one is rejected.
      const base = (process.env.APP_FRONTEND_URL || process.env.FRONTEND_URL || 'https://beautydoctors.gr').replace(/\/$/, '');
      const path = typeof data?.link === 'string' && data.link.startsWith('/') ? data.link : '/';
      const link = `${base}${path}`;

      const payload = {
        notification: {
          title,
          body: message,
        },
        // FCM only accepts a flat map of string values; nested objects or numbers make
        // the whole send fail, so the push never arrived.
        data: FirebaseService.toStringMap(data),
        webpush: {
          notification: { icon: `${base}/logo.png` },
          ...(link.startsWith('https://') ? { fcmOptions: { link } } : {}),
        },
        token,
      };

      const response = await admin.messaging().send(payload);
      this.logger.log(`Push notification sent successfully: ${response}`);
      return response;
    } catch (error) {
      this.logger.error(`Failed to send push notification: ${error.message}`);
      throw error;
    }
  }

  isInitialized(): boolean {
    return admin.apps.length > 0;
  }

  async sendToMultipleTokens(
    tokens: string[],
    title: string,
    message: string,
    data?: any,
  ): Promise<admin.messaging.BatchResponse | null> {
    try {
      if (!admin.apps.length) {
        this.logger.warn('Firebase not initialized - push notifications not sent');
        return null;
      }

      const base = (process.env.APP_FRONTEND_URL || process.env.FRONTEND_URL || 'https://beautydoctors.gr').replace(/\/$/, '');
      const path = typeof data?.link === 'string' && data.link.startsWith('/') ? data.link : '/';
      const link = `${base}${path}`;

      const payload: admin.messaging.MulticastMessage = {
        notification: {
          title,
          body: message,
        },
        data: FirebaseService.toStringMap(data),
        webpush: {
          notification: { icon: `${base}/logo.png` },
          ...(link.startsWith('https://') ? { fcmOptions: { link } } : {}),
        },
        tokens,
      };

      const response = await admin.messaging().sendEachForMulticast(payload);
      this.logger.log(`Batch push notifications sent: ${response.successCount}/${tokens.length}`);
      return response;
    } catch (error) {
      this.logger.error(`Failed to send batch push notifications: ${error.message}`);
      throw error;
    }
  }
}