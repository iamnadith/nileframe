import { runtimeConfiguration } from '@/configuration/runtime';

const isConfigured = (value?: string) => {
  const normalized = value?.trim();
  return Boolean(
    normalized &&
    !/^(replace-with|your-|example|change-me)/i.test(normalized),
  );
};

const googleConfiguration = (settings: Record<string, string>) => {
  return settings.PANEL_GOOGLE_ENABLED === '1' && isConfigured(settings.AUTH_GOOGLE_ID) &&
    isConfigured(settings.AUTH_GOOGLE_SECRET)
    ? { clientId: settings.AUTH_GOOGLE_ID, clientSecret: settings.AUTH_GOOGLE_SECRET } : null;
};
export const getGoogleConfiguration = async () => googleConfiguration(await runtimeConfiguration());
export const isGoogleAuthConfigured = async () => Boolean(await getGoogleConfiguration());

// The connector can read availability without receiving provider settings.
export async function configuredAuthMethods() {
  const settings = await runtimeConfiguration();
  return {
    google: Boolean(googleConfiguration(settings)),
    email: settings.PANEL_EMAIL_ENABLED === '1' && Boolean(settings.RESEND_API_KEY?.trim()),
    sms: settings.PANEL_SMS_ENABLED === '1' && Boolean(settings.TEXTLK_API_TOKEN?.trim()),
  };
}
