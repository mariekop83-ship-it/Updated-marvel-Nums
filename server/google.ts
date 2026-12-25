export interface GoogleProfile {
  sub: string;
  email: string;
  name: string;
  picture: string;
}

/** Verifies a Google Identity Services ID token (credential) via Google's tokeninfo endpoint. */
export async function verifyGoogleIdToken(idToken: string): Promise<GoogleProfile> {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) throw new Error('Google sign-in is not configured.');

  const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`);
  if (!res.ok) throw new Error('Google sign-in failed. Please try again.');
  const info: any = await res.json();

  const issOk = info.iss === 'accounts.google.com' || info.iss === 'https://accounts.google.com';
  if (info.aud !== clientId || !issOk) throw new Error('Google sign-in failed. Please try again.');
  if (Number(info.exp) * 1000 < Date.now()) throw new Error('Google sign-in expired. Please try again.');
  if (String(info.email_verified) !== 'true' || !info.email) throw new Error('Your Google email is not verified.');

  return {
    sub: String(info.sub),
    email: String(info.email).toLowerCase(),
    name: String(info.name || info.email.split('@')[0]),
    picture: String(info.picture || '')
  };
}
