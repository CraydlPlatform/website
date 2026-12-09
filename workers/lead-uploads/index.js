/* craydl.com lead-form uploads to Google Drive (AWS Lambda, Function URL).
   Adapted from trycraydl.com's api/upload-session.js (Vercel). Same Drive layout: one folder per lead inside
   "CRAYDL LEAD UPLOADS" (test uploads under "CRAYDL LEAD UPLOADS/_TEST"). The browser sends each file STRAIGHT to
   Drive through a resumable upload session created here, so file size is not limited by Lambda. No sharing is added.

   Google credentials live in SSM Parameter Store (SecureString), never in code or Terraform:
     /craydl/lead-uploads/google-client-id
     /craydl/lead-uploads/google-client-secret
     /craydl/lead-uploads/google-refresh-token
     /craydl/lead-uploads/drive-parent-id      (optional)
   Until the first three exist, GET answers { enabled: false } and the form shows only the "paste a link" field.
   They are re-read every 5 minutes, so adding them switches uploads on without a redeploy.

   GET                                                       -> { enabled }
   POST { action: 'folder' }                                 -> { folder, token, url }
   POST { action: 'file', folder, token, name, size, type }  -> { uploadUrl }   (browser PUTs the bytes there)
   POST { action: 'rename', folder, token, first, last, email } -> { url, name }
   The token is an HMAC of the folder id, so a caller can only add files to (or rename) the folder it was given.
   CORS (incl. preflight) is handled by the Function URL config in infra/lead_uploads.tf. */
'use strict';

const crypto = require('crypto');
const { SSMClient, GetParametersByPathCommand } = require('@aws-sdk/client-ssm');

const PROD_HOST = /^(?:www\.)?craydl\.com$/;
const ALLOWED_HOST = /^(?:www\.)?craydl\.com$|^localhost$|^127\.0\.0\.1$/;
const PARENT_NAME = 'CRAYDL LEAD UPLOADS';
const MAX_BYTES = 2 * 1024 * 1024 * 1024;   // ~2 GB per file
const EXT = /\.(pdf|dwg|dxf|rvt|rfa|skp|ifc|zip|e57|las|laz|rcp|rcs|jpe?g|png|gif|webp|heic|heif|tiff?|bmp|svg)$/i;
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const SSM_PATH = process.env.SSM_PATH || '/craydl/lead-uploads/';

const ssm = new SSMClient({});
let cfg = { at: 0, v: {} };
async function config() {
  if (Date.now() - cfg.at < 5 * 60 * 1000) return cfg.v;
  const v = {};
  let token;
  do {
    const r = await ssm.send(new GetParametersByPathCommand({ Path: SSM_PATH, WithDecryption: true, NextToken: token }));
    (r.Parameters || []).forEach(function (p) { v[p.Name.slice(SSM_PATH.length)] = p.Value; });
    token = r.NextToken;
  } while (token);
  cfg = { at: Date.now(), v };
  return v;
}
function enabled(c) { return !!(c['google-client-id'] && c['google-client-secret'] && c['google-refresh-token']); }
function hostOf(u) { try { return new URL(u).hostname; } catch (e) { return ''; } }
function folderUrl(id) { return 'https://drive.google.com/drive/folders/' + id; }
function q(s) { return String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'"); }
function clean(s, n) { return String(s || '').replace(/[\u0000-\u001f\\/]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n); }
function azDate() { return new Date(Date.now() - 7 * 3600 * 1000).toISOString().slice(0, 10); }   // Arizona, no DST

function reply(status, body) {
  return { statusCode: status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, body: JSON.stringify(body) };
}

let cached = { token: '', exp: 0 };
async function accessToken(c) {
  if (cached.token && Date.now() < cached.exp - 60000) return cached.token;
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: c['google-client-id'], client_secret: c['google-client-secret'],
      refresh_token: c['google-refresh-token'], grant_type: 'refresh_token'
    })
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error('oauth_failed');
  cached = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return cached.token;
}

module.exports.handler = async function (event) {
  const method = (event.requestContext && event.requestContext.http && event.requestContext.http.method) || 'GET';
  const c = await config();
  if (method === 'GET') return reply(200, { enabled: enabled(c) });
  if (method !== 'POST') return reply(405, { error: 'method_not_allowed' });
  if (!enabled(c)) return reply(503, { error: 'uploads_not_configured' });

  const headers = event.headers || {};
  const origin = headers.origin || headers.Origin || '';
  if (!origin || !ALLOWED_HOST.test(hostOf(origin))) return reply(403, { error: 'forbidden_origin' });

  let b = {};
  try { b = JSON.parse(event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString('utf8') : (event.body || '{}')); } catch (e) { b = {}; }
  const test = b.test === true || !PROD_HOST.test(hostOf(origin));

  const sign = (id) => crypto.createHmac('sha256', c['google-client-secret']).update('craydl-lead:' + id).digest('hex').slice(0, 32);
  const tokenOk = (id, t) => {
    if (typeof id !== 'string' || typeof t !== 'string' || !/^[A-Za-z0-9_-]{10,80}$/.test(id)) return false;
    const x = Buffer.from(sign(id)), y = Buffer.from(t);
    return x.length === y.length && crypto.timingSafeEqual(x, y);
  };
  async function drive(path, opts) {
    const t = await accessToken(c);
    const r = await fetch('https://www.googleapis.com/drive/v3/' + path, Object.assign({}, opts, {
      headers: Object.assign({ Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, (opts && opts.headers) || {})
    }));
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error('drive_' + r.status);
    return j;
  }
  async function findByName(name, parent) {
    const query = "name = '" + q(name) + "' and mimeType = '" + FOLDER_MIME + "' and trashed = false" + (parent ? " and '" + q(parent) + "' in parents" : '');
    const j = await drive('files?fields=files(id,name)&pageSize=5&supportsAllDrives=true&q=' + encodeURIComponent(query));
    return (j.files || [])[0] || null;
  }
  async function makeFolder(name, parent) {
    const body = { name, mimeType: FOLDER_MIME };
    if (parent) body.parents = [parent];
    return (await drive('files?fields=id&supportsAllDrives=true', { method: 'POST', body: JSON.stringify(body) })).id;
  }
  async function parent() {
    if (c['drive-parent-id']) return c['drive-parent-id'];
    const f = await findByName(PARENT_NAME, '');
    return f ? f.id : makeFolder(PARENT_NAME, '');
  }
  async function home() {
    const p = await parent();
    if (!test) return p;
    const f = await findByName('_TEST', p);
    return f ? f.id : makeFolder('_TEST', p);
  }

  try {
    if (b.action === 'folder') {
      const id = await makeFolder('Pending upload ' + azDate() + ' ' + crypto.randomBytes(3).toString('hex'), await home());
      return reply(200, { folder: id, token: sign(id), url: folderUrl(id) });
    }

    if (!tokenOk(b.folder, b.token)) return reply(403, { error: 'bad_token' });

    if (b.action === 'file') {
      const name = clean(b.name, 180);
      const size = Number(b.size) || 0;
      if (!name || !EXT.test(name)) return reply(400, { error: 'file_type_not_allowed' });
      if (size <= 0 || size > MAX_BYTES) return reply(400, { error: 'file_too_large' });
      const type = /^[\w.+-]+\/[\w.+-]+$/.test(String(b.type || '')) ? String(b.type) : 'application/octet-stream';
      const t = await accessToken(c);
      // Origin on the session request lets the browser PUT to the session URL cross-origin (Drive CORS).
      const r = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id,name', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Type': type, 'X-Upload-Content-Length': String(size), Origin: origin },
        body: JSON.stringify({ name, parents: [b.folder] })
      });
      const uploadUrl = r.headers.get('location');
      if (!r.ok || !uploadUrl) return reply(502, { error: 'session_failed' });
      return reply(200, { uploadUrl });
    }

    if (b.action === 'rename') {
      const who = clean([b.first, b.last].filter(Boolean).join(' '), 80) || 'Lead';
      const email = clean(b.email, 120);
      const base = who + ' - ' + (email || 'no email') + ' - ' + azDate();
      const taken = await findByName(base, await home());
      const name = taken && taken.id !== b.folder ? base + ' ' + crypto.randomBytes(2).toString('hex') : base;
      await drive('files/' + encodeURIComponent(b.folder) + '?fields=id&supportsAllDrives=true', { method: 'PATCH', body: JSON.stringify({ name }) });
      return reply(200, { url: folderUrl(b.folder), name });
    }

    return reply(400, { error: 'bad_action' });
  } catch (err) {
    console.log(JSON.stringify({ level: 'error', msg: 'lead-uploads', action: b.action, err: String(err && err.message).slice(0, 80) }));
    return reply(502, { error: 'drive_error' });
  }
};
