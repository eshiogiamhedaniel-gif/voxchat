const {onCall, HttpsError} = require('firebase-functions/v2/https');
const {onDocumentUpdated} = require('firebase-functions/v2/firestore');
const {initializeApp} = require('firebase-admin/app');
const {getFirestore, FieldValue} = require('firebase-admin/firestore');

initializeApp();
const db = getFirestore();
const REGION = 'europe-west1';
const text = (v, max=500) => String(v || '').trim().slice(0, max);
const required = (v, label, max=500) => {
  const out = text(v, max);
  if (!out) throw new HttpsError('invalid-argument', label + ' is required.');
  return out;
};
const signedIn = (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in to use VoxChat promotions.');
  return request.auth.uid;
};
async function isAdmin(uid) {
  const snap = await db.doc('users/' + uid).get();
  return snap.exists && snap.data().role === 'admin';
}
function safeId(uid) { return uid.replace(/[^a-zA-Z0-9_-]/g, '_'); }

exports.saveBusinessPage = onCall({region: REGION, enforceAppCheck: false}, async (request) => {
  const uid = signedIn(request);
  const d = request.data || {};
  const name = required(d.name, 'Business name', 80);
  const category = required(d.category, 'Category', 60);
  const country = required(d.country, 'Country', 80);
  const about = text(d.about, 700);
  const contact = text(d.contact, 160);
  const ref = db.doc('businessPages/' + safeId(uid));
  const existing = await ref.get();
  const record = {
    ownerUid: uid, name, category, country, about, publicContact: contact,
    status: existing.exists && existing.data().status === 'published' ? 'published' : 'pending_review',
    updatedAt: FieldValue.serverTimestamp()
  };
  if (!existing.exists) record.createdAt = FieldValue.serverTimestamp();
  await ref.set(record, {merge: true});
  return {ok: true, status: record.status, message: 'Business page submitted for review.'};
});

exports.submitPromotion = onCall({region: REGION, enforceAppCheck: false}, async (request) => {
  const uid = signedIn(request);
  const d = request.data || {};
  const name = required(d.name, 'Campaign name', 90);
  const content = required(d.content, 'Promotion description', 1200);
  const goal = required(d.goal, 'Campaign goal', 100);
  const country = text(d.country || 'Worldwide', 100);
  const age = text(d.age || '18+', 20);
  const interests = text(d.interests, 250);
  const budget = Number(d.budget);
  const currency = text(d.currency || 'NGN', 3).toUpperCase();
  const days = Number(d.days);
  if (!Number.isFinite(budget) || budget <= 0 || budget > 1000000000)
    throw new HttpsError('invalid-argument', 'Enter a valid positive daily budget.');
  if (!['NGN','USD','GBP','EUR','GHS','KES'].includes(currency))
    throw new HttpsError('invalid-argument', 'Unsupported campaign currency.');
  if (![3,7,14,30].includes(days))
    throw new HttpsError('invalid-argument', 'Choose a duration of 3, 7, 14 or 30 days.');
  const ref = db.collection('promotions').doc();
  await ref.set({
    ownerUid: uid, name, content, goal, country, age, interests,
    dailyBudget: budget, currency, durationDays: days,
    status: 'pending_review', paymentStatus: 'not_started',
    deliveryStatus: 'not_delivering',
    createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp()
  });
  return {ok: true, campaignId: ref.id, status: 'pending_review',
    message: 'Campaign submitted for review. It will not run or charge you until an approved payment flow is connected.'};
});


exports.reviewBusinessPage = onCall({region: REGION, enforceAppCheck: false}, async (request) => {
  const uid = signedIn(request);
  if (!(await isAdmin(uid))) throw new HttpsError('permission-denied', 'Only VoxChat administrators can review business pages.');
  const ownerUid = required(request.data && request.data.ownerUid, 'Business owner UID', 128);
  const decision = text(request.data && request.data.decision, 20);
  const reason = text(request.data && request.data.reason, 500);
  if (!['published','rejected'].includes(decision))
    throw new HttpsError('invalid-argument', 'Decision must be published or rejected.');
  const ref = db.doc('businessPages/' + safeId(ownerUid));
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'Business page not found.');
  await ref.update({status: decision, reviewReason: reason, reviewedBy: uid,
    reviewedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp()});
  await db.collection('promotionNotifications').add({
    ownerUid, type: decision === 'published' ? 'business_published' : 'business_rejected',
    title: decision === 'published' ? 'Business page published' : 'Business page needs changes',
    body: reason || (decision === 'published' ? 'Your business page is now visible to VoxChat users.' : 'Please update your business page and resubmit.'),
    read: false, createdAt: FieldValue.serverTimestamp()
  });
  return {ok: true, status: decision};
});

exports.reviewPromotion = onCall({region: REGION, enforceAppCheck: false}, async (request) => {
  const uid = signedIn(request);
  if (!(await isAdmin(uid))) throw new HttpsError('permission-denied', 'Only VoxChat administrators can review promotions.');
  const id = required(request.data && request.data.campaignId, 'Campaign ID', 140);
  const decision = text(request.data && request.data.decision, 20);
  const reason = text(request.data && request.data.reason, 500);
  if (!['approved','rejected'].includes(decision))
    throw new HttpsError('invalid-argument', 'Decision must be approved or rejected.');
  const ref = db.doc('promotions/' + id);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'Campaign not found.');
  await ref.update({status: decision, reviewReason: reason, reviewedBy: uid,
    reviewedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
    deliveryStatus: 'not_delivering'});
  await db.collection('promotionNotifications').add({
    ownerUid: snap.data().ownerUid, campaignId: id,
    type: decision === 'approved' ? 'campaign_approved' : 'campaign_rejected',
    title: decision === 'approved' ? 'Campaign approved' : 'Campaign needs changes',
    body: reason || (decision === 'approved' ? 'Your campaign passed review. It is not live until payment and delivery are enabled.' : 'Please review your campaign and make the requested changes.'),
    read: false, createdAt: FieldValue.serverTimestamp()
  });
  return {ok: true, status: decision};
});

