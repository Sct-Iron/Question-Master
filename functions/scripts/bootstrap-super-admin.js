import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import process from 'node:process';

initializeApp({ credential: applicationDefault() });

const auth = getAuth();
const db = getFirestore();
const args = process.argv.slice(2);
const apply = args.includes('--apply');
const emailIndex = args.indexOf('--email');
const email = emailIndex >= 0 ? args[emailIndex + 1]?.trim().toLowerCase() : '';
const password = process.env.SUPER_ADMIN_PASSWORD || '';

if (!email || !email.includes('@') || !password || password.length < 6) {
  console.error('Usage: set SUPER_ADMIN_PASSWORD, then run:');
  console.error('  npm run bootstrap-super-admin -- --email admin@example.com [--apply]');
  console.error('The password must be supplied through SUPER_ADMIN_PASSWORD and contain at least 6 characters.');
  process.exit(1);
}

if (!apply) {
  console.log(`Dry run: would create or update the super-admin account ${email}.`);
  console.log('Add --apply to make changes.');
  process.exit(0);
}

console.log(`Firebase project: ${process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || 'from service-account credentials'}`);

let user;
try {
  user = await auth.getUserByEmail(email);
  console.log(`Found existing Firebase Auth user: ${user.uid}`);
  user = await auth.updateUser(user.uid, { password, disabled: false });
} catch (error) {
  if (error.code !== 'auth/user-not-found') throw error;
  user = await auth.createUser({ email, password, emailVerified: false, disabled: false });
  console.log(`Created Firebase Auth user: ${user.uid}`);
}

const existingClaims = user.customClaims || {};
await auth.setCustomUserClaims(user.uid, {
  ...existingClaims,
  role: 'admin',
  isSuperAdmin: true,
});

await db.doc(`users/${user.uid}`).set({
  email,
  role: 'admin',
  status: 'approved',
  isSuperAdmin: true,
  updatedAt: FieldValue.serverTimestamp(),
}, { merge: true });

await db.doc('system/security').set({
  superAdminUid: user.uid,
  superAdminEmail: email,
  initializedAt: FieldValue.serverTimestamp(),
  source: 'bootstrap-super-admin-script',
}, { merge: true });

const [savedUser, refreshedUser] = await Promise.all([
  db.doc(`users/${user.uid}`).get(),
  auth.getUser(user.uid),
]);

console.log(`Super-admin account is ready: ${user.uid}`);
console.log(`Firestore users/${user.uid}: ${savedUser.exists ? 'verified' : 'NOT FOUND'}`);
console.log('Custom claims:', JSON.stringify(refreshedUser.customClaims || {}));
console.log('Firestore system/security: initialized');
console.log('Sign in again to receive the new custom claims.');
