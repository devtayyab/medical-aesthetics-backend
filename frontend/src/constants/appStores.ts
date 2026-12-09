// Store listings of the customer mobile app.
export const GOOGLE_PLAY_URL = 'https://play.google.com/store/apps/details?id=com.beautydoctor.clientapp';

/** True when the site runs inside the mobile app's WebView (no point linking to its own listing). */
export const isInsideMobileApp = (): boolean => {
  try {
    return (
      (window as any).isClientMobileApp === true ||
      window.localStorage.getItem('is_client_mobile_app') === 'true' ||
      navigator.userAgent.includes('BeautyDoctorMobileApp')
    );
  } catch {
    return false;
  }
};
