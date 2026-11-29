import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const SITE_ID = 'c6608ff9-497b-4734-8fe9-74132892d04c';
const DATA_BASE = 'https://www.wixapis.com/wix-data/v2';
const plan = JSON.parse(readFileSync('scripts/site-media-plan.json', 'utf8'));

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getToken() {
  if (process.env.WIX_API_TOKEN) return process.env.WIX_API_TOKEN;
  return execSync(`npx wix token --site ${SITE_ID}`, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore']
  }).trim();
}

const token = getToken();

async function apiOnce(method, url, body, allowNotFound) {
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: token,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' })
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await response.text();
  let data = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }
  }
  if (response.status === 404 && allowNotFound) return { __notFound: true };
  if (!response.ok) throw new Error(`${method} ${url} -> ${response.status}: ${JSON.stringify(data)}`);
  return data;
}

async function api(method, url, body, options = {}) {
  const attempts = options.attempts ?? 5;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await apiOnce(method, url, body, options.allowNotFound === true);
    } catch (error) {
      const message = String(error);
      const retryable = /\b(429|500|502|503|504)\b/.test(message) || /fetch failed/i.test(message);
      if (!retryable || attempt === attempts - 1) throw error;
      await sleep(500 * 2 ** attempt);
    }
  }
  throw new Error(`Unreachable retry path for ${method} ${url}`);
}

const values = Object.fromEntries(plan.fields.map((field) => [field.key, field.value]));
const report = {
  siteId: SITE_ID,
  collectionId: plan.collectionId,
  fields: plan.fields.length,
  collectionCreated: false,
  collectionReused: false,
  collectionRenamed: false,
  itemCreated: false,
  itemReused: false,
  patchedFields: [],
  verifiedFields: [],
  missingFields: []
};

const existingCollection = await api('GET', `${DATA_BASE}/collections/${plan.collectionId}`, undefined, {
  allowNotFound: true
});

if (existingCollection.__notFound) {
  await api('POST', `${DATA_BASE}/collections`, {
    collection: {
      id: plan.collectionId,
      displayName: plan.displayName,
      fields: plan.fields.map((field) => ({
        key: field.key,
        displayName: field.key,
        type: field.type
      })),
      permissions: {
        insert: 'ADMIN',
        update: 'ADMIN',
        remove: 'ADMIN',
        read: 'ANYONE'
      },
      plugins: [
        {
          type: 'SINGLE_ITEM',
          singleItemOptions: { singleItemId: plan.itemId }
        }
      ]
    }
  });
  report.collectionCreated = true;
} else {
  report.collectionReused = true;
  if (existingCollection.collection?.displayName !== plan.displayName) {
    await api('PATCH', `${DATA_BASE}/collections/${plan.collectionId}`, {
      dataCollection: {
        id: plan.collectionId,
        displayName: plan.displayName
      }
    });
    report.collectionRenamed = true;
  }
  const actual = new Set((existingCollection.collection?.fields ?? []).map((field) => field.key));
  report.missingFields = plan.fields.filter((field) => !actual.has(field.key)).map((field) => field.key);
  if (report.missingFields.length > 0) {
    throw new Error(`${plan.collectionId} missing fields: ${report.missingFields.join(', ')}`);
  }
}

const itemUrl = `${DATA_BASE}/items/${plan.itemId}?dataCollectionId=${plan.collectionId}&consistentRead=true`;
const existingItem = await api('GET', itemUrl, undefined, { allowNotFound: true });

if (existingItem.__notFound) {
  await api('POST', `${DATA_BASE}/items`, {
    dataCollectionId: plan.collectionId,
    dataItem: { id: plan.itemId, data: values }
  });
  report.itemCreated = true;
} else {
  report.itemReused = true;
  const current = existingItem.dataItem?.data ?? {};
  const fieldModifications = plan.fields
    .filter((field) => current[field.key] !== field.value)
    .map((field) => ({
      fieldPath: field.key,
      action: 'SET_FIELD',
      setFieldOptions: { value: field.value }
    }));
  if (fieldModifications.length > 0) {
    await api('PATCH', `${DATA_BASE}/items/${plan.itemId}`, {
      dataCollectionId: plan.collectionId,
      patch: { dataItemId: plan.itemId, fieldModifications }
    });
    report.patchedFields = fieldModifications.map((modification) => modification.fieldPath);
  }
}

const readback = await api('GET', itemUrl, undefined, { allowNotFound: true });
const saved = readback.dataItem?.data ?? {};
report.verifiedFields = plan.fields.filter((field) => saved[field.key] === field.value).map((field) => field.key);
if (report.verifiedFields.length !== plan.fields.length) {
  throw new Error(`${plan.collectionId} read-back mismatch: ${plan.fields.length - report.verifiedFields.length} fields`);
}

writeFileSync('.tmp/cms-media-seed-result.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
