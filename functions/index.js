const {onCall, onRequest, HttpsError} = require('firebase-functions/v2/https');
const {defineSecret} = require('firebase-functions/params');
const crypto = require('crypto');
const {onDocumentUpdated, onDocumentCreated, onDocumentDeleted} = require('firebase-functions/v2/firestore');
const {initializeApp} = require('firebase-admin/app');
const {getAuth} = require('firebase-admin/auth');
const {getFirestore, FieldValue, Timestamp} = require('firebase-admin/firestore');
const {getMessaging} = require('firebase-admin/messaging');

initializeApp();
const db = getFirestore();
const REGION = 'europe-west1';
const PAYSTACK_SECRET_KEY = defineSecret('PAYSTACK_SECRET_KEY');
const CLOUDFLARE_STREAM_API_TOKEN = defineSecret('CLOUDFLARE_STREAM_API_TOKEN');
const CLOUDFLARE_ACCOUNT_ID = defineSecret('CLOUDFLARE_ACCOUNT_ID');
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
  const direct = await db.doc('users/' + uid).get();
  if (!direct.exists) return false;
  const d = direct.data();
  return d.role === 'admin' || d.role === 'super_admin' || d.isAdmin === true || d.isSuperAdmin === true;
}
async function isSuperAdmin(uid) {
  const direct = await db.doc('users/' + uid).get();
  if (!direct.exists) return false;
  const d = direct.data();
  return d.role === 'super_admin' || d.isSuperAdmin === true;
}
async function requireDashboardAdmin(request) {
  const uid = signedIn(request);
  if (!(await isAdmin(uid))) throw new HttpsError('permission-denied', 'Administrator access denied.');
  return uid;
}
function adminAuditRecord(actorUid, action, targetType, targetId, details={}) {
  return {ref:db.collection('admin_audit_log').doc(), data:{
    actorUid, action, targetType, targetId:String(targetId || ''), details,
    createdAt:FieldValue.serverTimestamp()
  }};
}
function safeId(uid) { return uid.replace(/[^a-zA-Z0-9_-]/g, '_'); }

// One-time initial owner bootstrap: only the exact configured Firebase UID can claim this role.
const INITIAL_SUPER_ADMIN_EMAIL = 'eshiogiamhedaniel@gmail.com';
exports.claimInitialSuperAdmin = onCall({region: REGION, enforceAppCheck: false}, async (request) => {
  const uid = signedIn(request);
  const authUser = await getAuth().getUser(uid);
  if (String(authUser.email || '').trim().toLowerCase() !== INITIAL_SUPER_ADMIN_EMAIL || authUser.emailVerified !== true) {
    throw new HttpsError('permission-denied', 'Use the verified VoxChat owner email to activate Super Admin access.');
  }
  const profile = db.doc('users/' + uid);
  await profile.set({
    uid,
    role: 'super_admin',
    isAdmin: true,
    isSuperAdmin: true,
    superAdminSetupAt: FieldValue.serverTimestamp(),
    superAdminSetupMethod: 'owner_uid_claim'
  }, {merge:true});
  return {ok:true, role:'super_admin', account:authUser.phoneNumber || authUser.email || uid};
});

// Phase 1 admin dashboard data/actions. All reads and writes use Admin SDK only after canonical UID-profile authorization.
exports.adminDashboardData = onCall({region: REGION, enforceAppCheck: false}, async (request) => {
  await requireDashboardAdmin(request);
  const [userSnap, pageSnap, postSnap, reportSnap] = await Promise.all([
    db.collection('users').get(),
    db.collection('pageAccounts').get(),
    db.collection('pagePosts').get(),
    db.collection('reports').get()
  ]);
  const users = userSnap.docs.map(s => ({id:s.id, ...s.data()}))
    .filter(d => d.uid && d.id === d.uid);
  const toMillis = v => v && typeof v.toMillis === 'function' ? v.toMillis() :
    (typeof v === 'number' ? v : (typeof v === 'string' ? Date.parse(v) || 0 : 0));
  const offsetMinutes = Number(request.data && request.data.timezoneOffsetMinutes || 0);
  const localNow = new Date(Date.now() - offsetMinutes * 60000);
  const start = Date.UTC(localNow.getUTCFullYear(),localNow.getUTCMonth(),localNow.getUTCDate()) + offsetMinutes * 60000;
  const end = start + 86400000;
  const hasCreatedAt = users.some(u => u.createdAt !== undefined && u.createdAt !== null);
  const newUsersToday = hasCreatedAt ? users.filter(u => {
    const t = toMillis(u.createdAt); return t >= start && t < end;
  }).length : null;
  const reports = reportSnap.docs.map(s => {
    const d=s.data(); return {id:s.id, reason:text(d.reason,160), from:text(d.from,40),
      reported:text(d.reported,40), status:text(d.status || 'open',30), time:toMillis(d.time)};
  }).filter(r => r.status !== 'resolved').slice(0,200);
  const recentUsers = users.map(u => ({
    uid:u.uid, name:text(u.name || u.displayName || 'VoxChat user',80),
    username:text(u.username,50), phone:text(u.number || u.phone || u.phoneNumber,40),
    status:text(u.status || u.accountStatus || 'active',30), createdAt:toMillis(u.createdAt)
  })).sort((a,b)=>b.createdAt-a.createdAt).slice(0,100);
  const pages = pageSnap.docs.map(s => { const d=s.data(); return {
    id:s.id, name:text(d.name,80), username:text(d.username,40), country:text(d.country,80),
    ownerUid:text(d.ownerUid,128), status:text(d.status || 'active',30), verified:d.verified === true,
    createdAt:toMillis(d.createdAt)
  };}).sort((a,b)=>b.createdAt-a.createdAt);
  const posts = postSnap.docs.map(s => { const d=s.data(); return {
    id:s.id, pageId:text(d.pageId,128), authorName:text(d.authorName || d.pageUsername || 'Page',80),
    content:text(d.content,500), createdAt:toMillis(d.createdAt)
  };}).sort((a,b)=>b.createdAt-a.createdAt).slice(0,100);
  return {stats:{totalUsers:users.length,newUsersToday,totalPages:pageSnap.size,totalPagePosts:postSnap.size,openReports:reportSnap.docs.filter(s=>(s.data().status || 'open')!=='resolved').length,createdAtTracked:hasCreatedAt},
    users:recentUsers,pages,posts,reports};
});

exports.adminDashboardAction = onCall({region: REGION, enforceAppCheck: false}, async (request) => {
  const actorUid = await requireDashboardAdmin(request);
  const action = required(request.data && request.data.action, 'Action', 40);
  const id = required(request.data && request.data.id, 'Record ID', 160);
  if (action === 'verify_page' || action === 'unverify_page') {
    const ref=db.doc('pageAccounts/'+id), snap=await ref.get();
    if(!snap.exists) throw new HttpsError('not-found','Page not found.');
    const verified=action==='verify_page';
    const log=adminAuditRecord(actorUid,action,'page',id,{verified}), batch=db.batch();
    batch.set(ref,{verified,verifiedAt:verified?FieldValue.serverTimestamp():null,verifiedBy:verified?actorUid:null},{merge:true});
    batch.set(log.ref,log.data); await batch.commit();
  } else if (action === 'delete_page') {
    const ref=db.doc('pageAccounts/'+id), snap=await ref.get();
    if(!snap.exists) throw new HttpsError('not-found','Page not found.');
    const page=snap.data();
    const batch=db.batch();
    if(page.username) {
      const usernameRef=db.doc('pageUsernames/'+page.username), usernameSnap=await usernameRef.get();
      if(usernameSnap.exists && usernameSnap.data().pageId===id) batch.delete(usernameRef);
    }
    const log=adminAuditRecord(actorUid,action,'page',id,{name:text(page.name,80),username:text(page.username,40)});
    batch.delete(ref); batch.set(log.ref,log.data); await batch.commit();
  } else if (action === 'delete_post') {
    const ref=db.doc('pagePosts/'+id), snap=await ref.get();
    if(!snap.exists) throw new HttpsError('not-found','Page post not found.');
    const d=snap.data(), log=adminAuditRecord(actorUid,action,'page_post',id,{pageId:text(d.pageId,128)}), batch=db.batch();
    batch.delete(ref); batch.set(log.ref,log.data); await batch.commit();
  } else if (action === 'resolve_report') {
    const ref=db.doc('reports/'+id), snap=await ref.get();
    if(!snap.exists) throw new HttpsError('not-found','Report not found.');
    const log=adminAuditRecord(actorUid,action,'report',id,{reason:text(snap.data().reason,160)}), batch=db.batch();
    batch.set(ref,{status:'resolved',resolvedAt:FieldValue.serverTimestamp(),resolvedBy:actorUid},{merge:true});
    batch.set(log.ref,log.data); await batch.commit();
  } else {
    throw new HttpsError('invalid-argument','Unsupported admin action.');
  }
  return {ok:true,action,id};
});

exports.adminDashboardAudit = onCall({region: REGION, enforceAppCheck: false}, async (request) => {
  await requireDashboardAdmin(request);
  const snap=await db.collection('admin_audit_log').orderBy('createdAt','desc').limit(100).get();
  return {events:snap.docs.map(s=>{const d=s.data();return {id:s.id,actorUid:text(d.actorUid,128),
    action:text(d.action,40),targetType:text(d.targetType,40),targetId:text(d.targetId,160),
    createdAt:d.createdAt && typeof d.createdAt.toMillis==='function'?d.createdAt.toMillis():0};})};
});

exports.adminSetRole = onCall({region: REGION, enforceAppCheck: false}, async (request) => {
  const actorUid = signedIn(request);
  if (!(await isSuperAdmin(actorUid))) throw new HttpsError('permission-denied', 'Only the Super Admin can appoint or remove administrators.');
  const targetUid = required(request.data && request.data.uid, 'Target UID', 128);
  const role = text(request.data && request.data.role, 20);
  const reason = required(request.data && request.data.reason, 'Reason', 500);
  if (!['admin','user'].includes(role)) throw new HttpsError('invalid-argument', 'Choose admin or user.');
  if (targetUid === actorUid) throw new HttpsError('failed-precondition', 'You cannot change your own role.');
  let target;
  try { target = await getAuth().getUser(targetUid); }
  catch (e) { throw new HttpsError('not-found', 'The target authentication account was not found.'); }
  const profile = db.doc('users/' + targetUid);
  const snap = await profile.get();
  if (!snap.exists) throw new HttpsError('not-found', 'The target UID profile was not found.');
  if (snap.data().role === 'super_admin' || snap.data().isSuperAdmin === true)
    throw new HttpsError('failed-precondition', 'A Super Admin role cannot be changed here.');
  await profile.set({role, isAdmin: role === 'admin', roleChangedBy: actorUid,
    roleChangeReason: reason, roleChangedAt: FieldValue.serverTimestamp()}, {merge:true});
  await db.collection('adminNotifications').add({type:role === 'admin' ? 'admin_appointed' : 'admin_removed',
    targetUid, actorUid, reason, createdAt:FieldValue.serverTimestamp()});
  return {ok:true, uid:targetUid, role, name:target.displayName || target.phoneNumber || target.email || targetUid};
});

// Central admin activity feed: reads app-wide operational collections with Admin SDK privileges.
exports.adminGetActivity = onCall({region: REGION, enforceAppCheck: false}, async (request) => {
  const uid = signedIn(request);
  if (!(await isAdmin(uid))) throw new HttpsError('permission-denied', 'Only administrators can view app activity.');
  const specs = [
    {collection:'users', type:'user', date:'lastSeen', title:d=>d.name || d.displayName || 'User account', detail:d=>'Account activity · '+(d.status || d.accountStatus || 'active'), actor:d=>d.number || d.phone || ''},
    {collection:'statuses', type:'status', date:'createdAt', title:d=>'New status posted', detail:d=>text(d.text || d.mediaType || 'Status update',180), actor:d=>d.name || d.phone || ''},
    {collection:'calls', type:'call', date:'createdAt', title:d=>'Call activity', detail:d=>text((d.type || 'Voice')+' call · '+(d.status || 'started'),180), actor:d=>d.caller || d.from || ''},
        {collection:'reports', type:'report', date:'time', title:d=>'User report submitted', detail:d=>text(d.reason || 'Report',180), actor:d=>d.from || ''},
    {collection:'promotions', type:'promotion', date:'createdAt', title:d=>'Promotion / advert activity', detail:d=>text((d.name || 'Campaign')+' · '+(d.status || 'submitted')+' · '+(d.paymentStatus || ''),180), actor:d=>d.ownerUid || ''},
    {collection:'pagePosts', type:'page', date:'createdAt', title:d=>'Page post activity', detail:d=>text(d.text || d.content || 'Page post',180), actor:d=>d.ownerUid || d.uid || ''},
    {collection:'businessPages', type:'business', date:'updatedAt', title:d=>'Business page activity', detail:d=>text((d.name || 'Business page')+' · '+(d.status || 'updated'),180), actor:d=>d.ownerUid || ''},
    {collection:'campaignPayments', type:'payment', date:'createdAt', title:d=>'Campaign payment activity', detail:d=>text((d.status || 'Payment')+' · '+(d.currency || '')+' '+(d.amount || ''),180), actor:d=>d.ownerUid || ''},
    {collection:'promotionEvents', type:'ad_event', date:'createdAt', title:d=>'Promotion delivery event', detail:d=>text(d.type || d.event || 'Promotion event',180), actor:d=>d.ownerUid || ''},
    {collection:'communities', type:'community', date:'updatedAt', title:d=>'Community activity', detail:d=>text(d.name || d.title || 'Community updated',180), actor:d=>d.owner || d.ownerUid || ''},
    {collection:'userNotifications', type:'notification', date:'createdAt', title:d=>'User notification activity', detail:d=>text(d.title || d.type || 'Notification',180), actor:d=>d.ownerUid || ''},
    {collection:'promotionNotifications', type:'promotion_notice', date:'createdAt', title:d=>'Promotion notification', detail:d=>text(d.title || d.type || 'Promotion notification',180), actor:d=>d.ownerUid || ''},
    {collection:'adminNotifications', type:'admin', date:'createdAt', title:d=>'Admin event', detail:d=>text(d.type || 'Admin activity',180), actor:d=>d.actorUid || ''}
  ];
  const rows = await Promise.all(specs.map(async spec => {
    try {
      const snap = await db.collection(spec.collection).limit(100).get();
      return snap.docs.map(docSnap => {
        const d = docSnap.data(), raw = d[spec.date];
        const millis = raw && typeof raw.toMillis === 'function' ? raw.toMillis() :
          (typeof raw === 'number' ? raw : (raw ? Date.parse(raw) : 0));
        return {id:spec.collection+'_'+docSnap.id, type:spec.type, title:text(spec.title(d),120),
          detail:text(spec.detail(d),200), actor:text(spec.actor(d),80), at:millis || 0};
      });
    } catch (e) { return []; }
  }));
  const nestedSpecs = [
    {name:'reactions',type:'reaction',date:'createdAt',title:'Status / post reaction',detail:d=>text(d.reaction || d.emoji || 'Reaction',180),actor:d=>d.from || d.uid || ''},
    {name:'replies',type:'reply',date:'createdAt',title:'Status reply activity',detail:d=>text(d.text || 'Status reply',180),actor:d=>d.from || ''}
  ];
  const nestedRows = await Promise.all(nestedSpecs.map(async spec => {
    try {
      const snap = await db.collectionGroup(spec.name).limit(100).get();
      return snap.docs.map(docSnap => {
        const d=docSnap.data(),raw=d[spec.date];
        const millis=raw&&typeof raw.toMillis==='function'?raw.toMillis():(typeof raw==='number'?raw:(raw?Date.parse(raw):0));
        return {id:spec.name+'_'+docSnap.ref.path,type:spec.type,title:spec.title,detail:spec.detail(d),actor:text(spec.actor(d),80),at:millis||0};
      });
    } catch(e) { return []; }
  }));
  return {events:rows.flat().concat(nestedRows.flat()).sort((a,b)=>b.at-a.at).slice(0,200), refreshedAt:Date.now()};
});

exports.adminFindUser = onCall({region: REGION, enforceAppCheck: false}, async (request) => {
  const adminUid = signedIn(request);
  if (!(await isAdmin(adminUid))) throw new HttpsError('permission-denied', 'Only administrators can manage accounts.');
  const query = required(request.data && request.data.query, 'Enter a user UID or phone number', 128);
  let snap = await db.doc('users/' + query).get();
  if (!snap.exists) {
    let matches = await db.collection('users').where('uid', '==', query).limit(1).get();
    if (matches.empty) matches = await db.collection('users').where('number', '==', query).limit(1).get();
    if (matches.empty) matches = await db.collection('users').where('phone', '==', query).limit(1).get();
    if (!matches.empty) snap = matches.docs[0];
  }
  if (!snap.exists) throw new HttpsError('not-found', 'No user was found. Try their exact UID or phone number.');
  const d = snap.data(), uid = text(d.uid || snap.id, 128);
  let authUser; try { authUser = await getAuth().getUser(uid); } catch (e) {}
  return {uid, name:text(d.name || d.displayName || 'VoxChat user',80), phone:text(d.number || d.phone || '',40), status:d.accountStatus || (authUser && authUser.disabled ? 'suspended' : 'active')};
});

exports.adminSetUserStatus = onCall({region: REGION, enforceAppCheck: false}, async (request) => {
  const adminUid = signedIn(request);
  if (!(await isAdmin(adminUid))) throw new HttpsError('permission-denied', 'Only administrators can suspend or restore accounts.');
  const uid = required(request.data && request.data.uid, 'User UID', 128);
  const status = text(request.data && request.data.status, 20);
  const reason = required(request.data && request.data.reason, 'Policy reason', 500);
  if (!['active','suspended'].includes(status)) throw new HttpsError('invalid-argument', 'Invalid account status.');
  if (uid === adminUid) throw new HttpsError('failed-precondition', 'You cannot suspend your own administrator account.');
  try { await getAuth().updateUser(uid, {disabled:status === 'suspended'}); if (status === 'suspended') await getAuth().revokeRefreshTokens(uid); }
  catch (e) { throw new HttpsError('not-found', 'The authentication account could not be updated.'); }
  await db.doc('users/' + uid).set({accountStatus:status, accountStatusReason:reason, accountStatusChangedBy:adminUid, accountStatusChangedAt:FieldValue.serverTimestamp()}, {merge:true});
  await db.collection('adminNotifications').add({type:'account_'+status,targetUid:uid,actorUid:adminUid,reason,createdAt:FieldValue.serverTimestamp()});
  return {ok:true,status};
});

exports.adminDeleteUser = onCall({region: REGION, enforceAppCheck: false}, async (request) => {
  const adminUid = signedIn(request);
  if (!(await isAdmin(adminUid))) throw new HttpsError('permission-denied', 'Only administrators can permanently delete accounts.');
  const uid = required(request.data && request.data.uid, 'User UID', 128);
  const reason = required(request.data && request.data.reason, 'Policy reason', 500);
  if (uid === adminUid) throw new HttpsError('failed-precondition', 'You cannot delete your own administrator account.');
  try { await getAuth().deleteUser(uid); } catch (e) { if (e.code !== 'auth/user-not-found') throw new HttpsError('failed-precondition', 'The authentication account could not be deleted.'); }
  await db.doc('users/' + uid).delete();
  await db.collection('adminNotifications').add({type:'account_deleted',targetUid:uid,actorUid:adminUid,reason,createdAt:FieldValue.serverTimestamp()});
  return {ok:true,deleted:true};
});

exports.saveBusinessPage = onCall({region: REGION, enforceAppCheck: false}, async (request) => {
  const uid = signedIn(request);
  const d = request.data || {};
  const name = required(d.name, 'Business name', 80);
  const category = required(d.category, 'Category', 60);
  const countries = (Array.isArray(d.countries) ? d.countries : (d.country ? [d.country] : [])).map(v => text(v, 100)).filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).slice(0, 250);
  if (!countries.length) throw new HttpsError('invalid-argument', 'Select at least one business country.');
  const country = countries.length === 1 ? required(countries[0], 'Country', 80) : countries.length + ' countries selected';
  const about = text(d.about, 700);
  const contact = text(d.contact, 160);
  const imageUrl = (value, label) => { const url = text(value, 1000); if (url && !url.toLowerCase().startsWith('https://')) throw new HttpsError('invalid-argument', label + ' must be a public HTTPS image URL.'); return url; };
  const profilePhoto = imageUrl(d.profilePhoto, 'Profile photo');
  const coverPhoto = imageUrl(d.coverPhoto, 'Cover photo');
  const productsServices = Array.isArray(d.productsServices) ? d.productsServices.slice(0,20).map(x => text(x,180)).filter(Boolean) : [];
  const ref = db.doc('businessPages/' + safeId(uid));
  const existing = await ref.get();
  const record = {
    ownerUid: uid, name, category, country, countries, about, publicContact: contact,
    profilePhoto, coverPhoto, productsServices,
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
  const campaignType = text(d.campaignType || 'business', 20);
  if (!['profile','post','business','website'].includes(campaignType))
    throw new HttpsError('invalid-argument', 'Unsupported promotion type.');
  const destinationUrl = text(d.destinationUrl, 1000);
  if (destinationUrl && !/^https:\/\//i.test(destinationUrl))
    throw new HttpsError('invalid-argument', 'Promotion link must use HTTPS.');
  const targetCountries = (Array.isArray(d.targetCountries) ? d.targetCountries : (d.country && d.country !== 'Worldwide' && d.country !== 'Selected countries' ? [d.country] : [])).map(v => text(v, 100)).filter(v => v && v !== 'Worldwide').slice(0, 250);
  const country = targetCountries.length === 0 ? 'Worldwide' : (targetCountries.length === 1 ? targetCountries[0] : 'Selected countries');
  const ageMin = Number(d.ageMin ?? 18), ageMax = Number(d.ageMax ?? 65);
  const age = ageMin + '-' + ageMax;
  const interests = text(d.interests, 250);
  const budget = Number(d.budget);
  const currency = text(d.currency || 'NGN', 3).toUpperCase();
  const days = Number(d.days);
  const mediaUrl = text(d.mediaUrl, 1500);
  if (!Number.isSafeInteger(budget) || budget < 1800 || budget > 100000000)
    throw new HttpsError('invalid-argument', 'Choose a campaign amount from 1,800 to 100,000,000 in your selected currency.');
  if (d.termsAccepted !== true) throw new HttpsError('failed-precondition', 'Please review and accept the campaign payment terms before checkout.');
  if (!['NGN','USD','GHS','ZAR','KES','XOF'].includes(currency))
    throw new HttpsError('invalid-argument', 'This currency is not currently supported for checkout. Choose NGN, USD, GHS, ZAR, KES or XOF.');
  if (!Number.isInteger(ageMin) || !Number.isInteger(ageMax) || ageMin < 18 || ageMax > 65 || ageMax < ageMin)
    throw new HttpsError('invalid-argument', 'Choose an audience age between 18 and 65.');
  if (!Number.isInteger(days) || days < 1 || days > 30)
    throw new HttpsError('invalid-argument', 'Choose a duration between 1 and 30 days.');
  if (mediaUrl && !/^https:\/\//i.test(mediaUrl))
    throw new HttpsError('invalid-argument', 'The uploaded image URL must use HTTPS.');
  const ref = db.collection('promotions').doc();
  const adminFree = await isAdmin(uid);
  await ref.set({
    ownerUid: uid, name, content, goal, campaignType, destinationUrl, country, targetCountries,
    age, ageMin, ageMax, interests, mediaUrl, mediaType: text(d.mediaType || 'image', 10),
    placements: {voxchat: !d.placements || d.placements.voxchat !== false, messages: !!(d.placements && d.placements.messages)},
    callToAction: text(d.callToAction || 'Learn more', 40), specialAdCategory: d.specialAdCategory === true,
    totalBudget: budget, dailyBudget: budget,
    currency, durationDays: days, impressions: 0, clicks: 0, spentAmount: 0,
    status: 'pending_review', paymentStatus: adminFree ? 'paid' : 'not_started',
    adminComped: adminFree, deliveryStatus: 'not_delivering',
    createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp()
  });
  // Notify administrators only when the campaign is already paid or admin-comped.
  if (adminFree) {
    const admins = await db.collection('users').where('role', 'in', ['admin', 'super_admin']).get();
    await Promise.all(admins.docs.map(admin => db.collection('userNotifications').add({
      ownerUid: admin.id, type: 'promotion_review_required', campaignId: ref.id,
      title: 'New boost/ad awaiting approval',
      body: name + ' (' + campaignType + ') was submitted. Budget: ' + budget.toLocaleString('en-US') + ' ' + currency + '. Review it in Page → Boost Ad.',
      read: false, createdAt: FieldValue.serverTimestamp()
    })));
  }
  return {ok: true, campaignId: ref.id, status: 'pending_review', paymentRequired: !adminFree,
    message: adminFree ? 'Campaign submitted for admin approval. Payment is waived, but it will not appear until approved.' :
      'Campaign created. Complete payment to send it to the admin approval queue.'};
});


// Let a signed-in user see the state of their own profile promotion.
exports.getMyProfilePromotion = onCall({region: REGION, enforceAppCheck: false}, async (request) => {
  const uid = signedIn(request);
  const snap = await db.collection('promotions').where('ownerUid', '==', uid).limit(100).get();
  const rows = snap.docs.map(d => ({id: d.id, ...d.data()}))
    .filter(c => (c.campaignType || 'business') === 'profile')
    .sort((a,b) => ((b.updatedAt && b.updatedAt.toMillis ? b.updatedAt.toMillis() : 0) - (a.updatedAt && a.updatedAt.toMillis ? a.updatedAt.toMillis() : 0)));
  if (!rows.length) return {campaign: null};
  const c = rows[0];
  return {campaign: {id:c.id, status:c.status || 'pending_review', paymentStatus:c.paymentStatus || 'not_started', deliveryStatus:c.deliveryStatus || 'not_delivering', impressions:Number(c.impressions || 0), clicks:Number(c.clicks || 0)}};
});

// Return only safe public profile fields; never expose phone numbers, email or private account data.
exports.getPublicProfile = onCall({region: REGION, enforceAppCheck: false}, async (request) => {
  signedIn(request);
  const profileUid = required(request.data && request.data.uid, 'Profile UID', 128);
  let snap = await db.doc('users/' + profileUid).get();
  if (!snap.exists) {
    const matches = await db.collection('users').where('uid', '==', profileUid).limit(1).get();
    if (!matches.empty) snap = matches.docs[0];
  }
  if (!snap.exists) throw new HttpsError('not-found', 'This VoxChat profile was not found.');
  const d = snap.data();
  const privacy = d.privacy || {};
  return {
    uid: profileUid,
    name: text(d.name || d.displayName || 'VoxChat user', 60),
    // Public share links fail closed for restricted fields. "My contacts"
    // cannot be verified from the owner's device-local contact book here.
    about: privacy.about === 'Everyone' || !privacy.about ? text(d.about, 180) : '',
    photoURL: privacy.photo === 'Everyone' || !privacy.photo ? text(d.photoURL || d.avatarUrl, 1000) : '',
    country: text(d.country || d.countryName, 80)
  };
});

// Return approved, paid campaigns to authenticated VoxChat placements.
// The app must call this from its feed/profile/business surfaces to display ads.
exports.getSponsoredCampaigns = onCall({region: REGION, enforceAppCheck: false}, async (request) => {
  signedIn(request);
  const country = text(request.data && request.data.country, 100).toLowerCase();
  const campaignType = text(request.data && request.data.campaignType, 20);
  const ownerUid = text(request.data && request.data.ownerUid, 128);
  const snap = await db.collection('promotions')
    .where('status', '==', 'approved')
    .where('paymentStatus', '==', 'paid')
    .limit(100).get();
  const now = Date.now();
  const rows = snap.docs.map(docSnap => ({id: docSnap.id, ...docSnap.data()}))
    .filter(c => {
      const target = text(c.country || 'Worldwide', 100).toLowerCase();
      const paidAt = c.paidAt && c.paidAt.toMillis ? c.paidAt.toMillis() : 0;
      const startsAt = c.startsAt && c.startsAt.toMillis ? c.startsAt.toMillis() : paidAt;
      const endsAt = c.endsAt && c.endsAt.toMillis ? c.endsAt.toMillis() : (startsAt + Number(c.durationDays || 0) * 86400000);
      const targets = Array.isArray(c.targetCountries) ? c.targetCountries.map(v => String(v).toLowerCase()) : [target];
      const countryMatch = !targets.length || targets.includes('worldwide') || (!!country && targets.includes(country));
      const typeMatch = !campaignType || (c.campaignType || 'business') === campaignType;
      const ownerMatch = !ownerUid || c.ownerUid === ownerUid;
      const placement = text(request.data && request.data.placement, 20) || 'voxchat';
      const placementMatch = placement === 'messages' ? !!c.placements?.messages : (placement === 'voxchat' && (!c.placements || c.placements.voxchat !== false));
      return countryMatch && typeMatch && ownerMatch && placementMatch && startsAt <= now && endsAt > now && c.deliveryStatus !== 'paused';
    }).slice(0, 10);
  return {campaigns: rows.map(c => ({
    id: c.id, ownerUid: c.ownerUid, name: c.name, content: c.content, goal: c.goal,
    campaignType: c.campaignType || 'business', destinationUrl: c.destinationUrl || '',
    mediaUrl: c.mediaUrl || '', mediaType: c.mediaType || 'image', callToAction: c.callToAction || 'Learn more', placements: c.placements || {voxchat:true,messages:false}, country: c.country || 'Worldwide', targetCountries: c.targetCountries || [c.country || 'Worldwide'], ageMin: c.ageMin || 18, ageMax: c.ageMax || 65
  }))};
});

exports.recordPromotionEvent = onCall({region: REGION, enforceAppCheck: false}, async (request) => {
  const viewerUid = signedIn(request);
  const campaignId = required(request.data && request.data.campaignId, 'Campaign ID', 140);
  const eventType = text(request.data && request.data.eventType, 20);
  if (!['impression','click'].includes(eventType))
    throw new HttpsError('invalid-argument', 'Event must be impression or click.');
  const campaignRef = db.doc('promotions/' + campaignId);
  const campaignSnap = await campaignRef.get();
  if (!campaignSnap.exists) throw new HttpsError('not-found', 'Campaign not found.');
  const campaign = campaignSnap.data();
  if (campaign.status !== 'approved' || campaign.paymentStatus !== 'paid')
    throw new HttpsError('failed-precondition', 'This campaign is not eligible for delivery.');
  if (campaign.ownerUid === viewerUid)
    throw new HttpsError('permission-denied', 'Campaign owners cannot count their own ad activity.');
  const eventRef = db.collection('promotionEvents').doc();
  const countField = eventType === 'impression' ? 'impressions' : 'clicks';
  await db.runTransaction(async tx => {
    tx.create(eventRef, {campaignId, ownerUid: campaign.ownerUid, viewerUid, eventType,
      createdAt: FieldValue.serverTimestamp()});
    tx.set(campaignRef, {[countField]: FieldValue.increment(1),
      deliveryStatus: 'active', updatedAt: FieldValue.serverTimestamp()}, {merge: true});
  });
  return {ok: true};
});


async function uidForPhone(phone) {
  if (!phone) return '';
  const direct = await db.doc('users/' + phone).get();
  if (direct.exists && direct.data().uid) return text(direct.data().uid, 128);
  let matches = await db.collection('users').where('number', '==', phone).limit(1).get();
  if (matches.empty) matches = await db.collection('users').where('phone', '==', phone).limit(1).get();
  if (!matches.empty) return text(matches.docs[0].data().uid, 128);
  return '';
}
async function createStatusNotification(statusId, actorPhone, title, body, type) {
  const statusSnap = await db.doc('statuses/' + statusId).get();
  if (!statusSnap.exists) return;
  const status = statusSnap.data();
  const ownerPhone = text(status.phone || status.owner, 50);
  if (!ownerPhone || ownerPhone === actorPhone) return;
  const ownerUid = await uidForPhone(ownerPhone);
  if (!ownerUid) return;
  const actorUid = await uidForPhone(actorPhone);
  await db.collection('userNotifications').add({
    ownerUid, actorUid: actorUid || '', actorPhone,
    statusId, type, title, body, read: false,
    createdAt: FieldValue.serverTimestamp()
  });
}
// Send a push only after the caller's WebRTC offer is ready. The initial call
// document is created before microphone permission is requested, so triggering
// on document creation could alert the recipient for a call that never starts.
exports.notifyIncomingCall = onDocumentUpdated({
  region: REGION,
  document: 'calls/{callId}'
}, async (event) => {
  const before = event.data && event.data.before.data();
  const after = event.data && event.data.after.data();
  if (!before || !after || !after.offer) return;
  // Calls reuse a deterministic room document, so a later call can replace an
  // earlier offer. Compare SDP rather than requiring the previous offer to be absent.
  if (before.offer && before.offer.sdp === after.offer.sdp) return;
  if (!['ringing', 'calling'].includes(after.status)) return;
  const callee = text(after.callee, 40);
  const caller = text(after.caller, 40);
  if (!callee || !caller || callee === caller) return;

  // Phone-keyed profile documents are the app's call-routing index. Resolve
  // the Firebase UID, then read only that account's private FCM token records.
  const phoneProfile = await db.doc('users/' + callee).get();
  if (!phoneProfile.exists) return;
  const uid = text(phoneProfile.data().uid, 128);
  if (!uid) return;
  const tokenSnap = await db.collection('users').doc(uid).collection('fcmTokens').get();
  if (tokenSnap.empty) return;

  const tokenDocs = tokenSnap.docs.filter(d => {
    const token = d.data().token;
    return typeof token === 'string' && token.length > 20;
  });
  if (!tokenDocs.length) return;
  const type = after.type === 'video' ? 'video' : 'voice';
  const callerName = text(after.callerName || ('+' + caller), 60);
  const result = await getMessaging().sendEachForMulticast({
    tokens: tokenDocs.map(d => d.data().token),
    data: {
      kind: 'incoming_call',
      title: 'Incoming VoxChat ' + (type === 'video' ? 'video' : 'voice') + ' call',
      body: callerName + ' is calling you',
      caller,
      type,
      callId: event.params.callId,
      url: 'call.html?from=' + encodeURIComponent(caller) +
        '&type=' + encodeURIComponent(type) + '&incoming=1'
    },
    webpush: {
      headers: {Urgency: 'high', TTL: '60'},
      notification: {
        title: 'Incoming VoxChat ' + (type === 'video' ? 'video' : 'voice') + ' call',
        body: callerName + ' is calling you',
        icon: '/voxchat/icon.png',
        badge: '/voxchat/icon.png',
        requireInteraction: true,
        tag: 'vox-call-' + event.params.callId
      },
      fcmOptions: {link: 'call.html?from=' + encodeURIComponent(caller) +
        '&type=' + encodeURIComponent(type) + '&incoming=1'}
    }
  });

  const invalid = [];
  result.responses.forEach((response, index) => {
    if (!response.success && (
      response.error?.code === 'messaging/registration-token-not-registered' ||
      response.error?.code === 'messaging/invalid-registration-token'
    )) invalid.push(tokenDocs[index].ref);
  });
  if (invalid.length) {
    const batch = db.batch();
    invalid.forEach(ref => batch.delete(ref));
    await batch.commit();
  }
});

exports.notifyStatusReaction = onDocumentCreated({region: REGION, document: 'statuses/{statusId}/reactions/{reactionId}'}, async (event) => {
  const d = event.data && event.data.data();
  if (!d) return;
  const actorPhone = text(d.from || event.params.reactionId, 50);
  await createStatusNotification(event.params.statusId, actorPhone,
    'New status reaction', text(d.emoji, 12) + ' reacted to your status.', 'status_reaction');
});
exports.notifyStatusReply = onDocumentCreated({region: REGION, document: 'statuses/{statusId}/replies/{replyId}'}, async (event) => {
  const d = event.data && event.data.data();
  if (!d) return;
  const actorPhone = text(d.from, 50);
  const actorName = text(d.name || 'Someone', 60);
  await createStatusNotification(event.params.statusId, actorPhone,
    'New status reply', actorName + ': ' + text(d.text, 140), 'status_reply');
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

exports.getPendingPromotions = onCall({region: REGION, enforceAppCheck: false}, async (request) => {
  const uid = signedIn(request);
  if (!(await isAdmin(uid))) throw new HttpsError('permission-denied', 'Only VoxChat administrators can view campaigns awaiting approval.');
  const snap = await db.collection('promotions').where('status', '==', 'pending_review').limit(100).get();
  const campaigns = snap.docs.map(docSnap => {
    const d = docSnap.data();
    return {id: docSnap.id, ownerUid: d.ownerUid, name: d.name, content: d.content,
      goal: d.goal, campaignType: d.campaignType, country: d.country,
      targetCountries: d.targetCountries || [d.country || 'Worldwide'],
      ageMin: d.ageMin || 18, ageMax: d.ageMax || 65,
      totalBudget: d.totalBudget || d.dailyBudget, currency: d.currency || 'NGN',
      durationDays: d.durationDays, mediaUrl: d.mediaUrl || '', mediaType: d.mediaType || 'image',
      paymentStatus: d.paymentStatus || 'not_started', adminComped: !!d.adminComped,
      createdAt: d.createdAt && d.createdAt.toMillis ? d.createdAt.toMillis() : 0};
  }).sort((a,b)=>b.createdAt-a.createdAt);
  return {campaigns: campaigns.filter(c => c.paymentStatus === 'paid' || c.adminComped)};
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
  const current = snap.data();
  if (current.paymentStatus !== 'paid' && !current.adminComped)
    throw new HttpsError('failed-precondition', 'Campaign payment must be verified before admin review.');
  if (current.status !== 'pending_review')
    throw new HttpsError('failed-precondition', 'This campaign has already been reviewed.');
  const now = Date.now();
  await ref.update({status: decision, reviewReason: reason, reviewedBy: uid,
    reviewedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
    ...(decision === 'approved' ? {
      startsAt: Timestamp.fromMillis(now),
      endsAt: Timestamp.fromMillis(now + Number(current.durationDays || 1) * 86400000),
      deliveryStatus: 'queued'
    } : {deliveryStatus: 'not_delivering', paymentDisposition: current.paymentStatus === 'paid' ? 'paid_rejected_no_automatic_refund' : 'not_paid'})});
  await db.collection('promotionNotifications').add({
    ownerUid: snap.data().ownerUid, campaignId: id,
    type: decision === 'approved' ? 'campaign_approved' : 'campaign_rejected',
    title: decision === 'approved' ? 'Campaign approved' : 'Campaign needs changes',
    body: reason || (decision === 'approved' ? 'Your campaign passed review. It can now proceed to delivery when the ad service is available.' : 'Your campaign was not approved. The campaign payment is not automatically refunded under the displayed terms; applicable legal rights and payment-provider protections still apply.'),
    read: false, createdAt: FieldValue.serverTimestamp()
  });
  return {ok: true, status: decision};
});



// Start a private conversation from an approved, paid VoxChat promotion.
exports.startPromotionConversation = onCall({region: REGION, enforceAppCheck: false}, async (request) => {
  const uid = signedIn(request);
  const campaignId = required(request.data && request.data.campaignId, 'Campaign ID', 140);
  const campaignSnap = await db.doc('promotions/' + campaignId).get();
  if (!campaignSnap.exists) throw new HttpsError('not-found', 'This promotion is no longer available.');
  const campaign = campaignSnap.data();
  if (campaign.status !== 'approved' || (campaign.paymentStatus !== 'paid' && !campaign.adminComped))
    throw new HttpsError('failed-precondition', 'You can message only an approved promotion.');
  const now = Date.now();
  const startsAt = campaign.startsAt && campaign.startsAt.toMillis ? campaign.startsAt.toMillis() : 0;
  const endsAt = campaign.endsAt && campaign.endsAt.toMillis ? campaign.endsAt.toMillis() : 0;
  if ((startsAt && startsAt > now) || (endsAt && endsAt <= now) || campaign.deliveryStatus === 'paused')
    throw new HttpsError('failed-precondition', 'This promotion is not currently active.');
  if (campaign.ownerUid === uid) throw new HttpsError('failed-precondition', 'You cannot message your own promotion.');
  const [senderSnap, ownerSnap] = await Promise.all([
    db.doc('users/' + uid).get(), db.doc('users/' + campaign.ownerUid).get()
  ]);
  const sender = senderSnap.exists ? senderSnap.data() : {};
  const owner = ownerSnap.exists ? ownerSnap.data() : {};
  const phone = v => String(v || '').replace(/\D/g, '').replace(/^0/, '234');
  const senderNumber = phone(sender.number || sender.phone || sender.phoneNumber || request.auth.token.phone_number);
  const ownerNumber = phone(owner.number || owner.phone || owner.phoneNumber);
  if (senderNumber.length < 8 || ownerNumber.length < 8)
    throw new HttpsError('failed-precondition', 'A VoxChat phone number is missing from one of these accounts.');
  if (senderNumber === ownerNumber) throw new HttpsError('failed-precondition', 'You cannot message your own account.');
  const chatId = [senderNumber, ownerNumber].sort().join('_');
  const chatRef = db.doc('chats/' + chatId);
  const existing = await chatRef.get();
  const participants = existing.exists && Array.isArray(existing.data().participants)
    ? existing.data().participants : [senderNumber, ownerNumber];
  await chatRef.set({
    participants,
    adLead: true,
    adOwnerUid: campaign.ownerUid,
    adCampaignId: campaignId,
    adCampaignName: text(campaign.name || 'Promoted post', 100),
    adStartedByUid: uid,
    adStartedByNumber: senderNumber,
    lastText: existing.exists ? (existing.data().lastText || 'New message about your promotion') : 'New message about your promotion',
    updated: FieldValue.serverTimestamp()
  }, {merge:true});
  return {chatId, ownerNumber, campaignName: text(campaign.name || 'Promoted post', 100)};
});

exports.initializeCampaignPayment = onCall({region: REGION, secrets: [PAYSTACK_SECRET_KEY]}, async (request) => {
  const uid = signedIn(request);
  const campaignId = required(request.data && request.data.campaignId, 'Campaign ID', 140);
  const ref = db.doc('promotions/' + campaignId);
  const snap = await ref.get();
  if (!snap.exists || snap.data().ownerUid !== uid)
    throw new HttpsError('not-found', 'Campaign not found.');
  const campaign = snap.data();
  if (campaign.status !== 'pending_review')
    throw new HttpsError('failed-precondition', 'This campaign is not awaiting payment and review.');
  if (campaign.paymentStatus === 'paid')
    throw new HttpsError('already-exists', 'This campaign has already been paid for.');
  const supported = ['NGN','GHS','KES','USD'];
  if (!supported.includes(campaign.currency))
    throw new HttpsError('failed-precondition', 'Paystack checkout currently supports NGN, GHS, KES and USD campaigns.');
  const amountMajor = Number(campaign.totalBudget || (Number(campaign.dailyBudget) * Number(campaign.durationDays)));
  if (!Number.isSafeInteger(amountMajor) || amountMajor <= 0 || amountMajor > 100000000)
    throw new HttpsError('invalid-argument', 'Campaign total must be a whole-number amount within the supported limit.');
  const profileSnap = await db.doc('users/' + uid).get();
  const payerEmail = text(request.auth.token.email || (profileSnap.exists && profileSnap.data().email), 200);
  if (!payerEmail || !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(payerEmail))
    throw new HttpsError('failed-precondition', 'Add a valid email address to your VoxChat account before paying with Paystack.');
  const reference = 'VXC_' + campaignId.slice(0, 18) + '_' + crypto.randomBytes(8).toString('hex');
  const amountMinor = amountMajor * 100;
  const paymentRef = db.doc('campaignPayments/' + reference);
  await paymentRef.set({reference, campaignId, ownerUid: uid, amount: amountMinor,
    currency: campaign.currency, status: 'initializing', createdAt: FieldValue.serverTimestamp()});
  const response = await fetch('https://api.paystack.co/transaction/initialize', {
    method: 'POST',
    headers: {'Authorization': 'Bearer ' + PAYSTACK_SECRET_KEY.value(), 'Content-Type': 'application/json'},
    body: JSON.stringify({email: payerEmail, amount: amountMinor,
      currency: campaign.currency, reference, metadata: {campaignId, ownerUid: uid, purpose: 'voxchat_campaign'}})
  });
  const result = await response.json();
  if (!response.ok || !result.status || !result.data?.authorization_url) {
    await paymentRef.update({status: 'failed', failureMessage: text(result.message, 300)});
    throw new HttpsError('unavailable', 'Paystack could not start checkout. Check your account and try again.');
  }
  await paymentRef.update({status: 'pending', accessCode: result.data.access_code});
  await ref.update({paymentStatus: 'pending', paymentReference: reference, updatedAt: FieldValue.serverTimestamp()});
  return {authorizationUrl: result.data.authorization_url, reference};
});

exports.paystackWebhook = onRequest({region: REGION, secrets: [PAYSTACK_SECRET_KEY]}, async (req, res) => {
  if (req.method !== 'POST') return res.status(405).send('Method not allowed');
  const signature = req.headers['x-paystack-signature'];
  const expected = crypto.createHmac('sha512', PAYSTACK_SECRET_KEY.value()).update(req.rawBody).digest('hex');
  if (typeof signature !== 'string' || signature.length !== expected.length ||
      !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) {
    return res.status(401).send('Invalid signature');
  }
  const event = req.body || {};
  if (event.event !== 'charge.success' || !event.data?.reference) return res.status(200).send('Ignored');
  const reference = String(event.data.reference);
  const paymentRef = db.doc('campaignPayments/' + reference);
  try {
    const admins = await db.collection('users').where('role', 'in', ['admin', 'super_admin']).get();
    const adminNotificationRefs = admins.docs.map(admin => ({
      ownerUid: admin.id, ref: db.collection('userNotifications').doc()
    }));
    await db.runTransaction(async tx => {
      const paymentSnap = await tx.get(paymentRef);
      if (!paymentSnap.exists) return;
      const payment = paymentSnap.data();
      if (payment.status === 'paid') return;
      if (event.data.status !== 'success' ||
          Number(event.data.amount) !== Number(payment.amount) ||
          String(event.data.currency).toUpperCase() !== payment.currency) {
        tx.update(paymentRef, {status: 'verification_failed', updatedAt: FieldValue.serverTimestamp()});
        return;
      }
      const campaignRef = db.doc('promotions/' + payment.campaignId);
      const campaignSnap = await tx.get(campaignRef);
      if (!campaignSnap.exists || campaignSnap.data().ownerUid !== payment.ownerUid) {
        tx.update(paymentRef, {status: 'verification_failed', updatedAt: FieldValue.serverTimestamp()});
        return;
      }
      const campaign = campaignSnap.data();
      tx.update(paymentRef, {status: 'paid', paidAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp()});
      tx.update(campaignRef, {paymentStatus: 'paid',
        deliveryStatus: campaign.status === 'approved' ? 'queued' : 'waiting_for_review',
        paidAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp()});
      const notificationRef = db.collection('promotionNotifications').doc();
      tx.set(notificationRef, {ownerUid: payment.ownerUid, campaignId: payment.campaignId,
        type: 'payment_received', title: 'Campaign payment received',
        body: 'Your payment was verified. Campaign delivery will begin only when approval and ad delivery are available.',
        read: false, createdAt: FieldValue.serverTimestamp()});
      const campaignName = text(campaign.name || 'Campaign', 90);
      const campaignType = text(campaign.campaignType || 'promotion', 20);
      const budget = Number(campaign.totalBudget || payment.amount || 0);
      const currency = text(campaign.currency || payment.currency || 'NGN', 3);
      adminNotificationRefs.forEach(item => tx.set(item.ref, {
        ownerUid: item.ownerUid, type: 'promotion_review_required', campaignId: payment.campaignId,
        title: 'Paid boost/ad awaiting approval',
        body: campaignName + ' (' + campaignType + ') payment was verified. Budget: ' +
          budget.toLocaleString('en-US') + ' ' + currency + '. Review it in Page → Boost Ad.',
        read: false, createdAt: FieldValue.serverTimestamp()
      }));
    });
    return res.status(200).send('OK');
  } catch (error) {
    console.error('Paystack webhook processing failed', error);
    return res.status(500).send('Webhook processing failed');
  }
});


// Public Page accounts: every authenticated VoxChat member may create and manage their own Page.
exports.createPageAccount = onCall({region: REGION, enforceAppCheck: false}, async (request) => {
  const uid = signedIn(request), d = request.data || {};
  const name = required(d.name, 'Page name', 80);
  const username = required(d.username, 'Username', 30).toLowerCase().replace(/^@/, '');
  if (!/^[a-z0-9_]{3,30}$/.test(username)) throw new HttpsError('invalid-argument', 'Username must be 3–30 characters using letters, numbers or underscores.');
  const category = required(d.category, 'Category', 60);
  const description = text(d.description, 700);
  const country = required(d.country, 'Country', 80);
  const contact = text(d.contact, 160);
  const website = text(d.website, 300);
  if (website && !/^https:\/\//i.test(website)) throw new HttpsError('invalid-argument', 'Website must start with https://');
  const profilePhoto = text(d.profilePhoto, 1000), coverPhoto = text(d.coverPhoto, 1000);
  for (const [label, url] of [['Profile photo', profilePhoto], ['Cover photo', coverPhoto]]) {
    if (url && !/^https:\/\//i.test(url)) throw new HttpsError('invalid-argument', label + ' must be a public HTTPS URL.');
  }
  const pageRef = db.collection('pageAccounts').doc();
  const usernameRef = db.doc('pageUsernames/' + username);
  await db.runTransaction(async tx => {
    const [taken, owned] = await Promise.all([tx.get(usernameRef), tx.get(db.collection('pageAccounts').where('ownerUid','==',uid).limit(20))]);
    if (taken.exists) throw new HttpsError('already-exists', 'That Page username is already taken.');
    if (owned.docs.length >= 5) throw new HttpsError('resource-exhausted', 'You can create up to 5 Pages.');
    tx.create(usernameRef, {pageId:pageRef.id, ownerUid:uid, createdAt:FieldValue.serverTimestamp()});
    tx.create(pageRef, {ownerUid:uid, name, username, category, description, country, contact, website,
      profilePhoto, coverPhoto, status:'active', followers:0, following:0, createdAt:FieldValue.serverTimestamp(), updatedAt:FieldValue.serverTimestamp()});
  });
  return {ok:true, pageId:pageRef.id, username, status:'active'};
});

exports.getMyPageAccounts = onCall({region: REGION, enforceAppCheck: false}, async (request) => {
  const uid=signedIn(request);
  const snap=await db.collection('pageAccounts').where('ownerUid','==',uid).limit(20).get();
  return {pages:snap.docs.map(x=>({id:x.id,...x.data(),createdAt:x.data().createdAt?.toMillis?.()||0,updatedAt:x.data().updatedAt?.toMillis?.()||0}))};
});

exports.updatePageAccount = onCall({region: REGION, enforceAppCheck: false}, async (request) => {
  const uid=signedIn(request), id=required(request.data?.pageId,'Page ID',140), d=request.data||{};
  const ref=db.doc('pageAccounts/'+id), snap=await ref.get();
  if(!snap.exists) throw new HttpsError('not-found','Page not found.');
  if(snap.data().ownerUid!==uid) throw new HttpsError('permission-denied','You can only edit your own Page.');
  const patch={updatedAt:FieldValue.serverTimestamp()};
  for(const [field,max] of Object.entries({name:80,category:60,description:700,country:80,contact:160,website:300,profilePhoto:1000,coverPhoto:1000})) {
    if(d[field]!==undefined) patch[field]=text(d[field],max);
  }
  if(!patch.name && d.name!==undefined) throw new HttpsError('invalid-argument','Page name cannot be empty.');
  if(!patch.category && d.category!==undefined) throw new HttpsError('invalid-argument','Category cannot be empty.');
  if(!patch.country && d.country!==undefined) throw new HttpsError('invalid-argument','Country cannot be empty.');
  for(const field of ['website','profilePhoto','coverPhoto']) if(patch[field] && !/^https:\/\//i.test(patch[field])) throw new HttpsError('invalid-argument',field+' must use HTTPS.');
  await ref.update(patch); return {ok:true};
});

exports.getPublicPageAccount = onCall({region: REGION, enforceAppCheck: false}, async (request) => {
  signedIn(request);
  const id=text(request.data?.pageId,140), username=text(request.data?.username,30).toLowerCase().replace(/^@/,'');
  let snap;
  if(id) snap=await db.doc('pageAccounts/'+id).get();
  else if(username) { const key=await db.doc('pageUsernames/'+username).get(); if(key.exists) snap=await db.doc('pageAccounts/'+key.data().pageId).get(); }
  if(!snap?.exists || snap.data().status!=='active') throw new HttpsError('not-found','Page not found.');
  const d=snap.data();
  const followers=await db.collection('pageAccountFollows').where('pageId','==',snap.id).count().get();
  const mine=await db.doc('pageAccountFollows/'+snap.id+'_'+request.auth.uid).get();
  return {page:{id:snap.id,name:d.name,username:d.username,category:d.category,description:d.description,country:d.country,contact:d.contact,website:d.website,profilePhoto:d.profilePhoto,coverPhoto:d.coverPhoto,followers:followers.data().count,following:mine.exists,ownerUid:d.ownerUid}};
});

exports.followPageAccount = onCall({region: REGION, enforceAppCheck: false}, async (request) => {
  const uid=signedIn(request), pageId=required(request.data?.pageId,'Page ID',140);
  const pageRef=db.doc('pageAccounts/'+pageId), ref=db.doc('pageAccountFollows/'+pageId+'_'+uid);
  let following=false, ownerUid='', pageName='';
  await db.runTransaction(async tx=>{
    const [page,old]=await Promise.all([tx.get(pageRef),tx.get(ref)]);
    if(!page.exists || page.data().status!=='active') throw new HttpsError('not-found','Page not found.');
    ownerUid=page.data().ownerUid; pageName=page.data().name;
    if(ownerUid===uid) throw new HttpsError('failed-precondition','You cannot follow your own Page.');
    if(old.exists){tx.delete(ref);tx.update(pageRef,{followers:FieldValue.increment(-1),updatedAt:FieldValue.serverTimestamp()});following=false;}
    else {tx.create(ref,{pageId,followerUid:uid,ownerUid,createdAt:FieldValue.serverTimestamp()});tx.update(pageRef,{followers:FieldValue.increment(1),updatedAt:FieldValue.serverTimestamp()});following=true;}
  });
  if(following) await db.collection('userNotifications').add({ownerUid,type:'page_account_follow',title:'Your Page has a new follower',body:'A VoxChat member followed '+text(pageName,80)+'.',read:false,createdAt:FieldValue.serverTimestamp()});
  return {following};
});

exports.discoverPageAccounts = onCall({region: REGION, enforceAppCheck: false}, async (request) => {
  const uid=signedIn(request), term=text(request.data?.search,80).toLowerCase();
  const snap=await db.collection('pageAccounts').where('status','==','active').limit(100).get();
  const pages=[];
  for(const doc of snap.docs){const d=doc.data();if(term && !(text(d.name,80)+' '+text(d.username,30)+' '+text(d.category,60)).toLowerCase().includes(term))continue;
    const follow=await db.doc('pageAccountFollows/'+doc.id+'_'+uid).get();
    const count=await db.collection('pageAccountFollows').where('pageId','==',doc.id).count().get();
    pages.push({id:doc.id,name:d.name,username:d.username,category:d.category,country:d.country,profilePhoto:d.profilePhoto,followers:count.data().count,following:follow.exists});
  }
  return {pages};
});

// Page social feed: authenticated publishing, discovery, following, reactions and comments.
exports.createPagePost = onCall({region: REGION, enforceAppCheck: false}, async (request) => {
  const uid = signedIn(request), d = request.data || {};
  const content = text(d.content, 3000);
  const mediaUrl = text(d.mediaUrl, 1500);
  const mediaType = text(d.mediaType, 10);
  const mediaItems = Array.isArray(d.mediaItems) ? d.mediaItems.slice(0,5).map(m=>({url:text(m.url,1500),type:text(m.type,10)})) : [];
  if (!content && !mediaUrl && !mediaItems.length) throw new HttpsError('invalid-argument', 'Write text or attach a photo/video.');
  if (mediaItems.some(m=>!/^https:\/\//i.test(m.url)||!['image','video'].includes(m.type))) throw new HttpsError('invalid-argument','Attach valid HTTPS photos/videos.');
  if (mediaUrl && !/^https:\/\//i.test(mediaUrl)) throw new HttpsError('invalid-argument', 'Post media must use HTTPS.');
  if (mediaUrl && !['image','video'].includes(mediaType)) throw new HttpsError('invalid-argument', 'Choose a valid image or video attachment.');
  if (!mediaUrl && mediaType) throw new HttpsError('invalid-argument', 'Media type requires an uploaded file.');
  const profile = await db.doc('users/' + uid).get();
  const u = profile.exists ? profile.data() : {};
  const ref = await db.collection('pagePosts').add({
    ownerUid: uid, authorName: text(u.name || u.displayName || u.fullName || 'VoxChat user', 80),
    authorPhoto: text(u.photoURL || u.photoUrl || u.profilePhoto || '', 1000),
    content, mediaUrl, mediaType, mediaItems, reactionCount: 0, commentCount: 0, shareCount: 0,
    createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp()
  });
  return {ok:true, postId:ref.id};
});

exports.getPageFeed = onCall({region: REGION, enforceAppCheck: false}, async (request) => {
  const uid=signedIn(request);
  const snap = await db.collection('pagePosts').orderBy('createdAt','desc').limit(50).get();
  const posts = [];
  for (const docSnap of snap.docs) {
    const d = docSnap.data();
    const reaction = await docSnap.ref.collection('reactions').doc(uid).get();
    posts.push({id:docSnap.id, ownerUid:d.ownerUid, authorName:d.authorName || 'VoxChat user',
      authorPhoto:d.authorPhoto || '', content:d.content || '', mediaUrl:d.mediaUrl || '', mediaType:d.mediaType || '', mediaItems:Array.isArray(d.mediaItems)?d.mediaItems:[],
      myReaction:reaction.exists ? reaction.data().reaction : '', edited:!!d.edited,
      reactionCount:Number(d.reactionCount||0), commentCount:Number(d.commentCount||0),
      shareCount:Number(d.shareCount||0), createdAt:d.createdAt?.toMillis?.() || 0});
  }
  return {posts};
});

exports.editPagePost = onCall({region: REGION, enforceAppCheck: false}, async (request) => {
  const uid=signedIn(request), id=required(request.data?.postId,'Post ID',140);
  const content=text(request.data?.content,3000);
  if(!content) throw new HttpsError('invalid-argument','Post text cannot be empty.');
  const ref=db.doc('pagePosts/'+id), snap=await ref.get();
  if(!snap.exists) throw new HttpsError('not-found','Post not found.');
  if(snap.data().ownerUid!==uid) throw new HttpsError('permission-denied','You can only edit your own posts.');
  await ref.update({content,edited:true,updatedAt:FieldValue.serverTimestamp()});
  return {ok:true};
});

exports.deletePagePost = onCall({region: REGION, enforceAppCheck: false}, async (request) => {
  const uid=signedIn(request), id=required(request.data?.postId,'Post ID',140);
  const ref=db.doc('pagePosts/'+id), snap=await ref.get();
  if(!snap.exists) throw new HttpsError('not-found','Post not found.');
  if(snap.data().ownerUid!==uid) throw new HttpsError('permission-denied','You can only delete your own posts.');
  await db.recursiveDelete(ref);
  return {ok:true};
});


exports.reactToPagePost = onCall({region: REGION, enforceAppCheck: false}, async (request) => {
  const uid=signedIn(request), id=required(request.data?.postId,'Post ID',140);
  const reaction=text(request.data?.reaction || 'like',20);
  if (!['like','love','haha','wow','sad','angry'].includes(reaction)) throw new HttpsError('invalid-argument','Unsupported reaction.');
  const postRef=db.doc('pagePosts/'+id), reactionRef=postRef.collection('reactions').doc(uid);
  await db.runTransaction(async tx=>{
    const post=await tx.get(postRef); if(!post.exists) throw new HttpsError('not-found','Post not found.');
    const old=await tx.get(reactionRef);
    if(old.exists && old.data().reaction===reaction){tx.delete(reactionRef);tx.update(postRef,{reactionCount:FieldValue.increment(-1)});}
    else {tx.set(reactionRef,{ownerUid:uid,reaction,createdAt:FieldValue.serverTimestamp()});if(!old.exists)tx.update(postRef,{reactionCount:FieldValue.increment(1)});}
  });
  return {ok:true};
});

exports.addPageComment = onCall({region: REGION, enforceAppCheck: false}, async (request) => {
  const uid=signedIn(request), id=required(request.data?.postId,'Post ID',140);
  const content=required(request.data?.content,'Comment',1000);
  const postRef=db.doc('pagePosts/'+id), profile=await db.doc('users/'+uid).get(), u=profile.exists?profile.data():{};
  await db.runTransaction(async tx=>{
    const post=await tx.get(postRef);if(!post.exists)throw new HttpsError('not-found','Post not found.');
    const commentRef=postRef.collection('comments').doc();
    tx.set(commentRef,{ownerUid:uid,authorName:text(u.name||u.displayName||u.fullName||'VoxChat user',80),content,createdAt:FieldValue.serverTimestamp()});
    tx.update(postRef,{commentCount:FieldValue.increment(1)});
  });
  return {ok:true};
});

exports.getPageComments = onCall({region: REGION, enforceAppCheck: false}, async (request)=>{
  signedIn(request);const id=required(request.data?.postId,'Post ID',140);
  const snap=await db.collection('pagePosts').doc(id).collection('comments').orderBy('createdAt','asc').limit(100).get();
  return {comments:snap.docs.map(x=>({id:x.id,ownerUid:x.data().ownerUid||'',authorName:x.data().authorName||'VoxChat user',content:x.data().content||'',edited:!!x.data().edited,createdAt:x.data().createdAt?.toMillis?.()||0}))};
});

exports.editPageComment = onCall({region: REGION, enforceAppCheck: false}, async (request) => {
  const uid=signedIn(request), postId=required(request.data?.postId,'Post ID',140);
  const commentId=required(request.data?.commentId,'Comment ID',140);
  const content=required(request.data?.content,'Comment',1000);
  const postRef=db.doc('pagePosts/'+postId), commentRef=postRef.collection('comments').doc(commentId);
  const snap=await commentRef.get();
  if(!snap.exists)throw new HttpsError('not-found','Comment not found.');
  if(snap.data().ownerUid!==uid)throw new HttpsError('permission-denied','You can only edit your own comments.');
  await commentRef.update({content,edited:true,updatedAt:FieldValue.serverTimestamp()});
  return {ok:true};
});

exports.deletePageComment = onCall({region: REGION, enforceAppCheck: false}, async (request) => {
  const uid=signedIn(request), postId=required(request.data?.postId,'Post ID',140);
  const commentId=required(request.data?.commentId,'Comment ID',140);
  const postRef=db.doc('pagePosts/'+postId), commentRef=postRef.collection('comments').doc(commentId);
  await db.runTransaction(async tx=>{
    const [postSnap,commentSnap]=await Promise.all([tx.get(postRef),tx.get(commentRef)]);
    if(!postSnap.exists)throw new HttpsError('not-found','Post not found.');
    if(!commentSnap.exists)throw new HttpsError('not-found','Comment not found.');
    if(commentSnap.data().ownerUid!==uid)throw new HttpsError('permission-denied','You can only delete your own comments.');
    tx.delete(commentRef);
    tx.update(postRef,{commentCount:FieldValue.increment(-1),updatedAt:FieldValue.serverTimestamp()});
  });
  return {ok:true};
});


exports.followPageUser = onCall({region: REGION, enforceAppCheck: false}, async (request)=>{
  const uid=signedIn(request), target=required(request.data?.targetUid,'User ID',128);
  if(uid===target)throw new HttpsError('failed-precondition','You cannot follow yourself.');
  const targetSnap=await db.doc('users/'+target).get();if(!targetSnap.exists)throw new HttpsError('not-found','User not found.');
  const ref=db.doc('pageFollows/'+uid+'_'+target), snap=await ref.get();
  if(snap.exists){await ref.delete();return {following:false};}
  await ref.set({followerUid:uid,followingUid:target,createdAt:FieldValue.serverTimestamp()});
  return {following:true};
});

exports.getPageFollowStats = onCall({region: REGION, enforceAppCheck: false}, async (request) => {
  const uid=signedIn(request), target=text(request.data?.targetUid || uid,128);
  const [followers,following]=await Promise.all([
    db.collection('pageFollows').where('followingUid','==',target).count().get(),
    db.collection('pageFollows').where('followerUid','==',target).count().get()
  ]);
  return {uid:target,followers:followers.data().count,following:following.data().count};
});

exports.getPageFollowList = onCall({region: REGION, enforceAppCheck: false}, async (request) => {
  signedIn(request);
  const target=text(request.data?.targetUid || request.auth.uid,128);
  const kind=text(request.data?.kind || 'followers',20);
  if(!['followers','following'].includes(kind)) throw new HttpsError('invalid-argument','Choose followers or following.');
  const field=kind==='followers'?'followingUid':'followerUid';
  const resultField=kind==='followers'?'followerUid':'followingUid';
  const snap=await db.collection('pageFollows').where(field,'==',target).limit(100).get();
  const people=await Promise.all(snap.docs.map(async followDoc=>{
    const personUid=text(followDoc.data()[resultField],128);
    const profile=await db.doc('users/'+personUid).get();
    if(!profile.exists)return null;
    const u=profile.data();
    return {uid:personUid,name:text(u.name||u.displayName||u.fullName||'VoxChat user',80),
      photo:text(u.photoURL||u.photoUrl||u.profilePhoto||'',1000)};
  }));
  return {kind,users:people.filter(Boolean)};
});


exports.discoverPageUsers = onCall({region: REGION, enforceAppCheck: false}, async (request)=>{
  const uid=signedIn(request), term=text(request.data?.search,80).toLowerCase();
  const snap=await db.collection('users').limit(100).get();
  const users=[];
  for(const d of snap.docs){if(d.id===uid)continue;const u=d.data();
    const name=text(u.name||u.displayName||u.fullName||'',80);
    if(!name || (term && !name.toLowerCase().includes(term)))continue;
    const follow=await db.doc('pageFollows/'+uid+'_'+d.id).get();
    users.push({uid:d.id,name,photo:text(u.photoURL||u.photoUrl||u.profilePhoto||'',1000),following:follow.exists});
    if(users.length>=30)break;
  }
  return {users};
});


exports.notifyPageComment = onDocumentCreated({region: REGION, document: 'pagePosts/{postId}/comments/{commentId}'}, async (event) => {
  const comment=event.data?.data(); if(!comment) return;
  const post=await db.doc('pagePosts/'+event.params.postId).get(); if(!post.exists) return;
  const ownerUid=post.data().ownerUid;
  if(!ownerUid || ownerUid===comment.ownerUid) return;
  await db.collection('userNotifications').add({ownerUid,type:'page_comment',
    title:'New comment on your post',body:text(comment.authorName,80)+' commented: '+text(comment.content,180),
    postId:event.params.postId,read:false,createdAt:FieldValue.serverTimestamp()});
});

exports.notifyPageFollow = onDocumentCreated({region: REGION, document: 'pageFollows/{followId}'}, async (event) => {
  const follow=event.data?.data(); if(!follow) return;
  const follower=await db.doc('users/'+follow.followerUid).get();
  const u=follower.exists?follower.data():{};
  await db.collection('userNotifications').add({ownerUid:follow.followingUid,type:'page_follow',
    title:'You have a new follower',body:text(u.name||u.displayName||'Someone',80)+' started following you.',
    read:false,createdAt:FieldValue.serverTimestamp()});
});

exports.sharePagePost = onCall({region: REGION, enforceAppCheck: false}, async (request) => {
  const uid=signedIn(request), id=required(request.data?.postId,'Post ID',140);
  const postRef=db.doc('pagePosts/'+id), snap=await postRef.get();
  if(!snap.exists) throw new HttpsError('not-found','Post not found.');
  await postRef.update({shareCount:FieldValue.increment(1),updatedAt:FieldValue.serverTimestamp()});
  const ownerUid=snap.data().ownerUid;
  if(ownerUid && ownerUid!==uid) await db.collection('userNotifications').add({
    ownerUid,type:'page_share',title:'Your post was shared',body:'Someone shared your Page post.',
    postId:id,read:false,createdAt:FieldValue.serverTimestamp()
  });
  return {ok:true};
});
exports.notifyPageReaction = onDocumentCreated({region: REGION, document: 'pagePosts/{postId}/reactions/{userId}'}, async (event) => {
  const reaction=event.data?.data(); if(!reaction) return;
  const post=await db.doc('pagePosts/'+event.params.postId).get(); if(!post.exists) return;
  const ownerUid=post.data().ownerUid;
  if(!ownerUid || ownerUid===reaction.ownerUid) return;
  await db.collection('userNotifications').add({ownerUid,type:'page_reaction',
    title:'New reaction on your post',body:'Someone reacted to your Page post.',
    postId:event.params.postId,read:false,createdAt:FieldValue.serverTimestamp()});
});


// Creator monetization overview. Wallet values are written only by trusted admin/payment workflows.
exports.getCreatorMonetization = onCall({region: REGION, enforceAppCheck: false}, async (request) => {
  const uid = signedIn(request);
  const count = await db.collection('pageFollows').where('followingUid', '==', uid).count().get();
  const followers = Number(count.data().count || 0);
  const pageFollowerCount = await db.collection('pageAccountFollows').where('ownerUid','==',uid).count().get();
  const totalFollowers = Math.max(followers.data().count || 0, pageFollowerCount.data().count || 0);
  const walletSnap = await db.doc('creatorWallets/' + safeId(uid)).get();
  const d = walletSnap.exists ? walletSnap.data() : {};
  const history = Array.isArray(d.history) ? d.history.slice(0,30).map(x => ({
    description:text(x.description || 'Creator payment',120),
    amount:Number(x.amount || 0),
    date:x.date?.toMillis?.() || (Number(x.date)||0)
  })) : [];
  return {followers:totalFollowers, eligible:totalFollowers >= 10000, threshold:10000,
    wallet:{
      fixedPending:Number(d.fixedPending || 0), fixedPaid:Number(d.fixedPaid || 0),
      adSharePending:Number(d.adSharePending || 0), adSharePaid:Number(d.adSharePaid || 0),
      paymentStatus:text(d.paymentStatus || 'No payment recorded',60), history
    }};
});

// Keep public video engagement counters consistent with their subcollection records.
exports.videoLikeCreated = onDocumentCreated({document:'videoPosts/{postId}/likes/{uid}',region:REGION}, async (event) => {
  const postRef=event.data?.ref.parent.parent;
  if(postRef) await postRef.update({likes:FieldValue.increment(1),updatedAt:FieldValue.serverTimestamp()});
});
exports.videoLikeDeleted = onDocumentDeleted({document:'videoPosts/{postId}/likes/{uid}',region:REGION}, async (event) => {
  const postRef=event.data?.ref.parent.parent;
  if(postRef) await postRef.update({likes:FieldValue.increment(-1),updatedAt:FieldValue.serverTimestamp()});
});
exports.videoCommentCreated = onDocumentCreated({document:'videoPosts/{postId}/comments/{commentId}',region:REGION}, async (event) => {
  const postRef=event.data?.ref.parent.parent;
  if(postRef) await postRef.update({commentCount:FieldValue.increment(1),updatedAt:FieldValue.serverTimestamp()});
});
exports.videoCommentDeleted = onDocumentDeleted({document:'videoPosts/{postId}/comments/{commentId}',region:REGION}, async (event) => {
  const postRef=event.data?.ref.parent.parent;
  if(postRef) await postRef.update({commentCount:FieldValue.increment(-1),updatedAt:FieldValue.serverTimestamp()});
});


exports.recordVideoView = onCall({region:REGION, enforceAppCheck:false}, async (request) => {
  signedIn(request);
  const id=required(request.data && request.data.postId,'Video ID',140);
  const ref=db.doc('videoPosts/'+id), snap=await ref.get();
  if(!snap.exists) throw new HttpsError('not-found','Video not found.');
  await ref.update({views:FieldValue.increment(1)});
  return {ok:true};
});

/**
 * Create a Cloudflare Stream WebRTC live input. The WHIP publish URL is returned
 * only to the authenticated broadcaster; viewers receive only the WHEP playback URL.
 */
exports.createVideoLiveRoom = onCall({
  region: REGION,
  enforceAppCheck: false,
  secrets: [CLOUDFLARE_STREAM_API_TOKEN, CLOUDFLARE_ACCOUNT_ID]
}, async (request) => {
  const uid = signedIn(request);
  const title = required(request.data && request.data.title, 'Live title', 100);
  const existing = await db.collection('videoLives').where('hostUid','==',uid).where('status','==','live').limit(1).get();
  if (!existing.empty) throw new HttpsError('failed-precondition', 'End your current live broadcast before starting another one.');
  const token = CLOUDFLARE_STREAM_API_TOKEN.value();
  const accountId = CLOUDFLARE_ACCOUNT_ID.value();
  if (!token || !accountId) throw new HttpsError('failed-precondition', 'Cloudflare Stream is not configured. Ask the VoxChat administrator to add the Stream API secrets.');
  const response = await fetch('https://api.cloudflare.com/client/v4/accounts/' + encodeURIComponent(accountId) + '/stream/live_inputs', {
    method: 'POST',
    headers: {'Authorization':'Bearer ' + token, 'Content-Type':'application/json'},
    body: JSON.stringify({enabled:true, meta:{name:'VoxChat · ' + title, creatorUid:uid}, preferLowLatency:true, recording:{mode:'off', requireSignedURLs:false}})
  });
  const payload = await response.json().catch(()=>({}));
  if (!response.ok || payload.success !== true || !payload.result) {
    console.error('Cloudflare live input creation failed', response.status, payload.errors || payload);
    throw new HttpsError('unavailable', 'VoxChat could not create the live broadcast. Check the Cloudflare Stream subscription and API token.');
  }
  const input = payload.result;
  const publishUrl = input.webRTC && input.webRTC.url;
  const playbackUrl = input.webRTCPlayback && input.webRTCPlayback.url;
  if (!input.uid || !publishUrl || !playbackUrl) throw new HttpsError('internal', 'Cloudflare did not return the required WebRTC broadcast URLs.');
  const room = db.collection('videoLives').doc();
  await room.set({
    hostUid:uid, hostName:text(request.auth.token.name || request.auth.token.email || 'VoxChat creator',100),
    title, status:'live', viewerCount:0, provider:'cloudflare-stream-webrtc',
    providerInputId:input.uid, playbackUrl, createdAt:FieldValue.serverTimestamp()
  });
  return {roomId:room.id, publishUrl, playbackUrl, provider:'cloudflare-stream-webrtc'};
});

exports.endVideoLiveRoom = onCall({
  region: REGION,
  enforceAppCheck: false,
  secrets: [CLOUDFLARE_STREAM_API_TOKEN, CLOUDFLARE_ACCOUNT_ID]
}, async (request) => {
  const uid = signedIn(request);
  const roomId = required(request.data && request.data.roomId, 'Live room ID', 140);
  const roomRef = db.collection('videoLives').doc(roomId);
  const snap = await roomRef.get();
  if (!snap.exists) throw new HttpsError('not-found', 'Live room not found.');
  const room = snap.data();
  if (room.hostUid !== uid) throw new HttpsError('permission-denied', 'Only the creator can end this live stream.');
  if (room.status === 'ended') return {ok:true};
  const token = CLOUDFLARE_STREAM_API_TOKEN.value();
  const accountId = CLOUDFLARE_ACCOUNT_ID.value();
  if (!token || !accountId) throw new HttpsError('failed-precondition', 'Cloudflare Stream is not configured.');
  if (room.providerInputId) {
    const response = await fetch('https://api.cloudflare.com/client/v4/accounts/' + encodeURIComponent(accountId) + '/stream/live_inputs/' + encodeURIComponent(room.providerInputId), {
      method:'DELETE', headers:{'Authorization':'Bearer ' + token}
    });
    if (!response.ok && response.status !== 404) {
      const payload = await response.json().catch(()=>({}));
      console.error('Cloudflare live input deletion failed', response.status, payload.errors || payload);
      throw new HttpsError('unavailable', 'The broadcast could not be closed cleanly. Please try again.');
    }
  }
  await roomRef.update({status:'ended', endedAt:FieldValue.serverTimestamp()});
  return {ok:true};
});


exports.notifyVideoCreatorFollowed = onDocumentCreated({region:REGION, document:'videoFollows/{followId}'}, async (event) => {
  const d = event.data && event.data.data();
  if (!d || !d.creatorUid || !d.followerUid || d.creatorUid === d.followerUid) return;
  const follower = await db.doc('users/' + d.followerUid).get();
  const actorName = text(follower.exists && (follower.data().name || follower.data().displayName), 80) || 'A VoxChat member';
  await db.collection('userNotifications').add({
    ownerUid:d.creatorUid, actorUid:d.followerUid, type:'new_follower',
    title:'New follower', body:actorName + ' started following you.',
    read:false, createdAt:FieldValue.serverTimestamp()
  });
});

exports.notifyFollowersOfNewVideo = onDocumentCreated({region:REGION, document:'videoPosts/{postId}'}, async (event) => {
  const d = event.data && event.data.data();
  if (!d || !d.ownerUid) return;
  const followers = await db.collection('videoFollows').where('creatorUid','==',d.ownerUid).limit(450).get();
  if (followers.empty) return;
  const batch = db.batch();
  followers.docs.forEach(f => {
    const ref = db.collection('userNotifications').doc();
    batch.set(ref,{ownerUid:f.data().followerUid,actorUid:d.ownerUid,type:'new_video',
      title:'New video',body:text(d.authorName || 'A creator',80) + ' posted a new video.',
      videoId:event.params.postId,read:false,createdAt:FieldValue.serverTimestamp()});
  });
  await batch.commit();
});

exports.notifyFollowersOfLiveStream = onDocumentCreated({region:REGION, document:'videoLives/{roomId}'}, async (event) => {
  const d = event.data && event.data.data();
  if (!d || !d.hostUid || d.status !== 'live') return;
  const followers = await db.collection('videoFollows').where('creatorUid','==',d.hostUid).limit(450).get();
  if (followers.empty) return;
  const batch = db.batch();
  followers.docs.forEach(f => {
    const ref = db.collection('userNotifications').doc();
    batch.set(ref,{ownerUid:f.data().followerUid,actorUid:d.hostUid,type:'creator_live',
      title:'Creator is live',body:text(d.hostName || 'A creator',80) + ' is live now: ' + text(d.title,100),
      liveRoomId:event.params.roomId,read:false,createdAt:FieldValue.serverTimestamp()});
  });
  await batch.commit();
});


// Page tools: secure inbox, automatic replies, scheduled publishing, reviews and staff roles.
const {onSchedule} = require('firebase-functions/v2/scheduler');

exports.updatePageAccountDetails = onCall({region:REGION, enforceAppCheck:false}, async request => {
  const uid=signedIn(request), pageId=required(request.data?.pageId,'Page ID',140), d=request.data||{};
  const ref=db.doc('pageAccounts/'+pageId), snap=await ref.get();
  if(!snap.exists) throw new HttpsError('not-found','Page not found.');
  if(snap.data().ownerUid!==uid) throw new HttpsError('permission-denied','Only the Page owner can edit Page details.');
  const patch={updatedAt:FieldValue.serverTimestamp()};
  const limits={name:80,category:60,description:700,country:80,contact:160,address:240,phone:40,email:160,openingHours:1000,website:300,profilePhoto:1000,coverPhoto:1000,cta:40,ctaUrl:300};
  for(const [k,max] of Object.entries(limits)) if(d[k]!==undefined) patch[k]=text(d[k],max);
  for(const k of ['website','profilePhoto','coverPhoto']) if(patch[k] && !/^https:\/\//i.test(patch[k])) throw new HttpsError('invalid-argument',k+' must use HTTPS.');
  if(patch.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(patch.email)) throw new HttpsError('invalid-argument','Enter a valid email address.');
  await ref.update(patch); return {ok:true};
});

exports.configurePageAutoReply = onCall({region:REGION,enforceAppCheck:false}, async request=>{
  const uid=signedIn(request), pageId=required(request.data?.pageId,'Page ID',140);
  const message=required(request.data?.message,'Automatic reply',1000);
  const enabled=request.data?.enabled!==false;
  const ref=db.doc('pageAccounts/'+pageId), snap=await ref.get();
  if(!snap.exists || snap.data().ownerUid!==uid) throw new HttpsError('permission-denied','Only the Page owner can configure replies.');
  await ref.update({autoReply:{enabled,message,updatedAt:FieldValue.serverTimestamp()},updatedAt:FieldValue.serverTimestamp()});
  return {ok:true};
});

exports.startPageConversation = onCall({region:REGION,enforceAppCheck:false}, async request=>{
  const uid=signedIn(request), pageId=required(request.data?.pageId,'Page ID',140);
  const pageRef=db.doc('pageAccounts/'+pageId), page=await pageRef.get();
  if(!page.exists || page.data().status!=='active') throw new HttpsError('not-found','Page not found.');
  const p=page.data(); if(p.ownerUid===uid) throw new HttpsError('failed-precondition','Open the inbox as a visitor to start a conversation.');
  const id=pageId+'_'+uid, ref=db.doc('pageConversations/'+id), old=await ref.get();
  if(!old.exists) await ref.create({pageId,ownerUid:p.ownerUid,customerUid:uid,status:'open',lastMessage:'',lastMessageAt:FieldValue.serverTimestamp(),createdAt:FieldValue.serverTimestamp(),unreadForOwner:0,unreadForCustomer:0});
  return {conversationId:id,pageName:p.name};
});

exports.sendPageMessage = onCall({region:REGION,enforceAppCheck:false}, async request=>{
  const uid=signedIn(request), id=required(request.data?.conversationId,'Conversation ID',180);
  const body=required(request.data?.message,'Message',3000), ref=db.doc('pageConversations/'+id), snap=await ref.get();
  if(!snap.exists) throw new HttpsError('not-found','Conversation not found.');
  const c=snap.data(), isOwner=c.ownerUid===uid, isCustomer=c.customerUid===uid;
  if(!isOwner&&!isCustomer) throw new HttpsError('permission-denied','You are not part of this conversation.');
  if(c.status==='closed') throw new HttpsError('failed-precondition','This conversation is closed.');
  const messageRef=ref.collection('messages').doc();
  await db.runTransaction(async tx=>{
    tx.create(messageRef,{senderUid:uid,message:body,createdAt:FieldValue.serverTimestamp(),read:false});
    tx.update(ref,{lastMessage:body.slice(0,180),lastMessageAt:FieldValue.serverTimestamp(),
      unreadForOwner:isCustomer?FieldValue.increment(1):0,unreadForCustomer:isOwner?FieldValue.increment(1):0});
  });
  if(isCustomer){
    const page=await db.doc('pageAccounts/'+c.pageId).get(), auto=page.exists?page.data().autoReply:null;
    if(auto?.enabled && text(auto.message,1000)){
      const autoRef=ref.collection('messages').doc();
      await autoRef.set({senderUid:c.ownerUid,message:text(auto.message,1000),automated:true,createdAt:FieldValue.serverTimestamp(),read:false});
      await ref.update({lastMessage:text(auto.message,180),lastMessageAt:FieldValue.serverTimestamp()});
    }
    await db.collection('userNotifications').add({ownerUid:c.ownerUid,type:'page_message',title:'New Page message',body:'A visitor sent your Page a message.',pageId:c.pageId,conversationId:id,read:false,createdAt:FieldValue.serverTimestamp()});
  }
  return {ok:true,messageId:messageRef.id};
});

exports.getPageInbox = onCall({region:REGION,enforceAppCheck:false}, async request=>{
  const uid=signedIn(request), pageId=text(request.data?.pageId,140);
  let q;
  if(pageId){
    const p=await db.doc('pageAccounts/'+pageId).get();
    if(!p.exists) throw new HttpsError('not-found','Page not found.');
    if(p.data().ownerUid===uid) q=db.collection('pageConversations').where('pageId','==',pageId).limit(100);
    else q=db.collection('pageConversations').where('pageId','==',pageId).where('customerUid','==',uid).limit(100);
  } else q=db.collection('pageConversations').limit(100);
  const snap=await q.get();
  const rows=snap.docs.map(d=>({id:d.id,...d.data(),lastMessageAt:d.data().lastMessageAt?.toMillis?.()||0})).filter(c=>pageId ? (c.pageId===pageId && (c.ownerUid===uid || c.customerUid===uid)) : c.customerUid===uid);
  return {conversations:rows.sort((a,b)=>b.lastMessageAt-a.lastMessageAt)};
});

exports.getPageConversationMessages = onCall({region:REGION,enforceAppCheck:false}, async request=>{
  const uid=signedIn(request), id=required(request.data?.conversationId,'Conversation ID',180);
  const ref=db.doc('pageConversations/'+id), c=await ref.get();
  if(!c.exists || ![c.data().ownerUid,c.data().customerUid].includes(uid)) throw new HttpsError('permission-denied','Conversation access denied.');
  const snap=await ref.collection('messages').orderBy('createdAt','asc').limit(200).get();
  if(c.data().ownerUid===uid) await ref.update({unreadForOwner:0});
  else await ref.update({unreadForCustomer:0});
  return {messages:snap.docs.map(d=>({id:d.id,...d.data(),createdAt:d.data().createdAt?.toMillis?.()||0}))};
});

exports.setPageStaffRole = onCall({region:REGION,enforceAppCheck:false}, async request=>{
  const uid=signedIn(request), pageId=required(request.data?.pageId,'Page ID',140), targetUid=required(request.data?.uid,'Staff UID',128);
  const role=text(request.data?.role,20);
  if(!['admin','editor','moderator','advertiser','remove'].includes(role)) throw new HttpsError('invalid-argument','Unsupported Page role.');
  const pageRef=db.doc('pageAccounts/'+pageId), p=await pageRef.get();
  if(!p.exists || p.data().ownerUid!==uid) throw new HttpsError('permission-denied','Only the Page owner can manage staff.');
  if(targetUid===uid) throw new HttpsError('failed-precondition','The owner role cannot be changed.');
  await getAuth().getUser(targetUid).catch(()=>{throw new HttpsError('not-found','Staff account not found.');});
  const staffRef=db.doc('pageAccounts/'+pageId+'/staff/'+targetUid);
  if(role==='remove') await staffRef.delete();
  else await staffRef.set({uid:targetUid,role,addedBy:uid,updatedAt:FieldValue.serverTimestamp()});
  return {ok:true,role};
});

exports.createPageReview = onCall({region:REGION,enforceAppCheck:false}, async request=>{
  const uid=signedIn(request), pageId=required(request.data?.pageId,'Page ID',140), rating=Number(request.data?.rating), review=text(request.data?.review,1200);
  if(!Number.isInteger(rating)||rating<1||rating>5) throw new HttpsError('invalid-argument','Rating must be 1 to 5.');
  const pageRef=db.doc('pageAccounts/'+pageId), reviewRef=db.doc('pageAccounts/'+pageId+'/reviews/'+uid);
  await db.runTransaction(async tx=>{
    const [p,old]=await Promise.all([tx.get(pageRef),tx.get(reviewRef)]);
    if(!p.exists||p.data().status!=='active') throw new HttpsError('not-found','Page not found.');
    if(p.data().ownerUid===uid) throw new HttpsError('failed-precondition','Page owners cannot review their own Page.');
    const previous=old.exists?Number(old.data().rating||0):0, count=Number(p.data().reviewCount||0), total=Number(p.data().ratingTotal||0);
    tx.set(reviewRef,{pageId,ownerUid:uid,rating,review,updatedAt:FieldValue.serverTimestamp(),createdAt:old.exists?old.data().createdAt:FieldValue.serverTimestamp()});
    tx.update(pageRef,{reviewCount:count+(old.exists?0:1),ratingTotal:total-previous+rating,averageRating:(total-previous+rating)/(count+(old.exists?0:1)),updatedAt:FieldValue.serverTimestamp()});
  });
  return {ok:true};
});

exports.getPageReviews = onCall({region:REGION,enforceAppCheck:false}, async request=>{
  signedIn(request);const pageId=required(request.data?.pageId,'Page ID',140);
  const snap=await db.collection('pageAccounts/'+pageId+'/reviews').orderBy('createdAt','desc').limit(100).get();
  return {reviews:snap.docs.map(d=>({uid:d.id,rating:d.data().rating,review:d.data().review||'',createdAt:d.data().createdAt?.toMillis?.()||0}))};
});

exports.schedulePagePost = onCall({region:REGION,enforceAppCheck:false}, async request=>{
  const uid=signedIn(request), pageId=required(request.data?.pageId,'Page ID',140), content=text(request.data?.content,3000);
  const scheduledAt=Number(request.data?.scheduledAt), mediaItems=Array.isArray(request.data?.mediaItems)?request.data.mediaItems.slice(0,5):[];
  if(!content&&!mediaItems.length) throw new HttpsError('invalid-argument','Add text or media.');
  if(!Number.isFinite(scheduledAt)||scheduledAt<Date.now()+60000||scheduledAt>Date.now()+90*86400000) throw new HttpsError('invalid-argument','Choose a time at least one minute and within 90 days.');
  if(mediaItems.some(m=>!/^https:\/\//i.test(text(m.url,1500))||!['image','video'].includes(m.type))) throw new HttpsError('invalid-argument','Invalid media attachment.');
  const p=await db.doc('pageAccounts/'+pageId).get();
  if(!p.exists||p.data().ownerUid!==uid) throw new HttpsError('permission-denied','Only the Page owner can schedule posts.');
  const ref=await db.collection('scheduledPagePosts').add({pageId,pageOwnerUid:uid,authorName:p.data().name,pageUsername:p.data().username,authorPhoto:p.data().profilePhoto||'',content,mediaItems,scheduledAt:Timestamp.fromMillis(scheduledAt),status:'scheduled',createdAt:FieldValue.serverTimestamp()});
  return {ok:true,scheduledPostId:ref.id};
});

exports.publishScheduledPagePosts = onSchedule({region:REGION,schedule:'every 1 minutes',timeZone:'UTC',maxInstances:1},async()=>{
  const now=Timestamp.now(), snap=await db.collection('scheduledPagePosts').where('scheduledAt','<=',now).limit(100).get();
  for(const item of snap.docs){
    if(item.data().status!=='scheduled') continue;
    const lock=await db.runTransaction(async tx=>{
      const fresh=await tx.get(item.ref);if(!fresh.exists||fresh.data().status!=='scheduled'||fresh.data().scheduledAt.toMillis()>Date.now())return null;
      tx.update(item.ref,{status:'publishing',publishingAt:FieldValue.serverTimestamp()});return fresh.data();
    });
    if(!lock)continue;
    try{
      const post=await db.collection('pagePosts').add({pageId:lock.pageId,pageOwnerUid:lock.pageOwnerUid,ownerUid:lock.pageOwnerUid,authorName:lock.authorName,pageUsername:lock.pageUsername,authorPhoto:lock.authorPhoto,content:lock.content,mediaItems:lock.mediaItems||[],reactionCount:0,commentCount:0,shareCount:0,createdAt:FieldValue.serverTimestamp(),updatedAt:FieldValue.serverTimestamp()});
      await item.ref.update({status:'published',postId:post.id,publishedAt:FieldValue.serverTimestamp()});
    }catch(e){await item.ref.update({status:'failed',error:text(e.message,300),failedAt:FieldValue.serverTimestamp()});}
  }
});
