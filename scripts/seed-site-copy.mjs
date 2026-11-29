import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const SITE_ID = "c6608ff9-497b-4734-8fe9-74132892d04c";
const ITEM_ID = "SINGLE_ITEM_ID";
const PRIMARY_LOCALE = "en";
const LOCALES = ["en", "es", "it"];
const DATA_BASE = "https://www.wixapis.com/data/v2";
const ITEMS_BASE = "https://www.wixapis.com/wix-data/v2";
const CONTENT_BASE = "https://www.wixapis.com/translation-content/v1";
const PUBLISHED_BASE = "https://www.wixapis.com/translation-published-content/v3";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getToken() {
  if (process.env.WIX_API_TOKEN) return process.env.WIX_API_TOKEN;
  return execSync(`npx wix token --site ${SITE_ID}`, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
}

const token = getToken();

async function apiOnce(method, url, body, allowNotFound) {
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: token,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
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
  if (!response.ok) {
    throw new Error(`${method} ${url} -> ${response.status}: ${JSON.stringify(data)}`);
  }
  return data;
}

async function api(method, url, body, options = {}) {
  const attempts = options.attempts ?? 4;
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

function toFieldKey(localKey) {
  const parts = localKey.split(/[^A-Za-z0-9]+/).filter(Boolean);
  const key = parts
    .map((part, index) =>
      index === 0 ? part.toLowerCase() : part.charAt(0).toUpperCase() + part.slice(1),
    )
    .join("");
  return /^[A-Za-z]/.test(key) ? key : `f${key}`;
}

function toTextValue(value) {
  return typeof value === "string" ? value : JSON.stringify(value);
}

const CLEAN_TITLES = {
  faq: "FAQ",
  nav: "Navigation",
};

function titleize(namespace) {
  return CLEAN_TITLES[namespace] ?? namespace
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function readJson(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

const primary = readJson("scripts/site-copy-primary.json");
const translations = {
  es: readJson(".wix/multilingual/translations/es.json"),
  it: readJson(".wix/multilingual/translations/it.json"),
};

const groups = {};
for (const key of Object.keys(primary)) {
  const dot = key.indexOf(".");
  const namespace = dot === -1 ? "common" : key.slice(0, dot);
  const localKey = dot === -1 ? key : key.slice(dot + 1);
  groups[namespace] ??= [];
  groups[namespace].push({
    key,
    fieldKey: toFieldKey(localKey),
    values: Object.fromEntries(
      LOCALES.map((locale) => [locale, translations[locale]?.[key] ?? primary[key]]),
    ),
  });
}

const namespaces = Object.keys(groups).sort();
const schemaManifest = readJson("scripts/site-copy-schema-ids.json");
const report = {
  siteId: SITE_ID,
  namespaces: namespaces.length,
  fields: 0,
  collectionsCreated: [],
  collectionsReused: [],
  fieldsAdded: [],
  itemsCreated: [],
  itemsReused: [],
  itemsPatched: [],
  schemasCreated: [],
  schemasReused: [],
  contentsCreated: [],
  contentsReused: [],
  publishedVerified: 0,
  collectionsRenamed: [],
  missingTranslations: {},
  namespacesDetail: [],
};

for (const locale of ["es", "it"]) {
  report.missingTranslations[locale] = Object.keys(primary).filter(
    (key) => translations[locale]?.[key] === undefined,
  );
}

for (const [index, namespace] of namespaces.entries()) {
  const group = groups[namespace];
  const collectionId = `site-copy-${namespace}`;
  const displayName = titleize(namespace);
  const fieldKeys = group.map((field) => field.fieldKey);

  const existingCollection = await api(
    "GET",
    `${DATA_BASE}/collections/${collectionId}`,
    undefined,
    {
      allowNotFound: true,
    },
  );
  if (existingCollection.__notFound) {
    const fields = group.map((field) => ({
      key: field.fieldKey,
      type: "TEXT",
      displayName: field.key,
    }));
    await api(
      "POST",
      `${DATA_BASE}/collections`,
      {
        collection: {
          id: collectionId,
          displayName,
          fields,
          permissions: {
            insert: "ADMIN",
            update: "ADMIN",
            remove: "ADMIN",
            read: "ANYONE",
          },
          plugins: [
            {
              type: "SINGLE_ITEM",
              singleItemOptions: { singleItemId: ITEM_ID },
            },
            {
              type: "MULTILINGUAL",
              multilingualOptions: { translatableFieldKeys: fieldKeys },
            },
          ],
        },
      },
      { attempts: 6 },
    );
    report.collectionsCreated.push(collectionId);
  } else {
    if (existingCollection.collection?.displayName !== displayName) {
      await api(
        "PATCH",
        `${DATA_BASE}/collections/${collectionId}`,
        {
          dataCollection: {
            id: collectionId,
            displayName,
          },
        },
        { attempts: 6 },
      );
      report.collectionsRenamed.push(collectionId);
    }
    const actualKeys = new Set(
      (existingCollection.collection?.fields ?? []).map((field) => field.key),
    );
    const missingFields = group.filter((field) => !actualKeys.has(field.fieldKey));
    for (const field of missingFields) {
      await api(
        "POST",
        `${DATA_BASE}/collections/create-field`,
        {
          dataCollectionId: collectionId,
          field: {
            key: field.fieldKey,
            type: "TEXT",
            displayName: field.key,
          },
        },
        { attempts: 6 },
      );
      actualKeys.add(field.fieldKey);
      report.fieldsAdded.push(`${collectionId}:${field.fieldKey}`);
    }
    if (missingFields.length > 0) await sleep(500);
    report.collectionsReused.push(collectionId);
  }

  const data = Object.fromEntries(
    group.map((field) => [field.fieldKey, field.values[PRIMARY_LOCALE]]),
  );
  const existingItem = await api(
    "GET",
    `${ITEMS_BASE}/items/${ITEM_ID}?dataCollectionId=${collectionId}&consistentRead=true`,
    undefined,
    { allowNotFound: true },
  );
  if (existingItem.__notFound) {
    await api(
      "POST",
      `${ITEMS_BASE}/items`,
      {
        dataCollectionId: collectionId,
        dataItem: { id: ITEM_ID, data },
      },
      { attempts: 6 },
    );
    report.itemsCreated.push(collectionId);
  } else {
    const current = existingItem.dataItem?.data ?? {};
    const fieldModifications = group
      .filter((field) => current[field.fieldKey] !== data[field.fieldKey])
      .map((field) => ({
        fieldPath: field.fieldKey,
        action: "SET_FIELD",
        setFieldOptions: { value: data[field.fieldKey] },
      }));
    if (fieldModifications.length > 0) {
      await api(
        "PATCH",
        `${ITEMS_BASE}/items/${ITEM_ID}`,
        {
          dataCollectionId: collectionId,
          patch: { dataItemId: ITEM_ID, fieldModifications },
        },
        { attempts: 6 },
      );
      report.itemsPatched.push(collectionId);
    }
    report.itemsReused.push(collectionId);
  }

  const schemaId = schemaManifest.schemas[collectionId];
  if (!schemaId) {
    throw new Error(`Missing schema id for ${collectionId} in scripts/site-copy-schema-ids.json`);
  }
  const schema = {
    id: schemaId,
    key: {
      appId: schemaManifest.appId,
      entityType: collectionId,
      scope: schemaManifest.scope,
    },
  };
  report.schemasReused.push(collectionId);

  const contents = {};
  for (const locale of ["es", "it"]) {
    const existingContents = await api("POST", `${CONTENT_BASE}/contents/query`, {
      query: {
        filter: {
          schemaId: schema.id,
          entityId: ITEM_ID,
          locale,
        },
      },
    });
    const existing = (existingContents.contents ?? [])[0];
    if (existing) {
      contents[locale] = { id: existing.id, created: false };
      report.contentsReused.push(`${collectionId}:${locale}`);
      continue;
    }

    const fields = Object.fromEntries(
      group.map((field) => [
        field.fieldKey,
        {
          textValue: toTextValue(field.values[locale]),
          published: true,
          updatedBy: "EXTERNAL_APP",
        },
      ]),
    );
    const entries = Object.entries(fields);
    let contentId = null;
    let created = false;
    let lastError = null;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      try {
        const createdContent = await api(
          "POST",
          `${CONTENT_BASE}/contents`,
          {
            content: {
              schemaId: schema.id,
              entityId: ITEM_ID,
              locale,
              fields,
            },
          },
          { attempts: 6 },
        );
        contentId = createdContent.content?.id ?? null;
        created = true;
        break;
      } catch (error) {
        lastError = error;
        const retryQuery = await api("POST", `${CONTENT_BASE}/contents/query`, {
          query: {
            filter: {
              schemaId: schema.id,
              entityId: ITEM_ID,
              locale,
            },
          },
        });
        const recovered = (retryQuery.contents ?? [])[0];
        if (recovered) {
          contentId = recovered.id;
          break;
        }
        await sleep(750 * (attempt + 1));
      }
    }
    if (!contentId) {
      const [firstKey, firstField] = entries[0];
      const single = await api(
        "POST",
        `${CONTENT_BASE}/contents`,
        {
          content: {
            schemaId: schema.id,
            entityId: ITEM_ID,
            locale,
            fields: { [firstKey]: firstField },
          },
        },
        { attempts: 8 },
      );
      contentId = single.content?.id ?? null;
      if (!contentId) throw lastError ?? new Error(`No content id for ${collectionId}:${locale}`);
      created = true;
    }
    const initial = await api("GET", `${CONTENT_BASE}/contents/${contentId}`);
    let currentFields = initial.content?.fields ?? {};
    for (const [key, value] of entries) {
      if (currentFields[key]?.textValue === value.textValue) continue;
      for (let attempt = 0; attempt < 12; attempt += 1) {
        try {
          const patched = await api(
            "PATCH",
            `${CONTENT_BASE}/contents/${contentId}`,
            {
              content: {
                schemaId: schema.id,
                fields: { [key]: value },
              },
            },
            { attempts: 6 },
          );
          currentFields = patched.content?.fields ?? currentFields;
          break;
        } catch (error) {
          const refreshed = await api("GET", `${CONTENT_BASE}/contents/${contentId}`);
          currentFields = refreshed.content?.fields ?? currentFields;
          if (currentFields[key]?.textValue === value.textValue) break;
          if (attempt === 11) throw error;
          await sleep(1000 * (attempt + 1));
        }
      }
    }
    contents[locale] = { id: contentId, created, recovered: !created };
    if (created) {
      report.contentsCreated.push(`${collectionId}:${locale}`);
    } else {
      report.contentsReused.push(`${collectionId}:${locale}`);
    }
  }

  for (const locale of ["es", "it"]) {
    let verified = null;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const published = await api("POST", `${PUBLISHED_BASE}/published-contents/query`, {
        query: {
          filter: {
            $and: [
              { "schemaKey.appId": { $eq: schema.key.appId } },
              { "schemaKey.entityType": { $eq: collectionId } },
              { "schemaKey.scope": { $eq: schema.key.scope } },
              { entityId: { $eq: ITEM_ID } },
              { locale: { $eq: locale } },
            ],
          },
        },
      });
      const match = (published.publishedContent ?? []).find(
        (entry) => entry.entityId === ITEM_ID && entry.locale === locale,
      );
      if (match) {
        verified = { id: match.id, fields: match.fields?.length ?? 0 };
        break;
      }
      await sleep(300 * (attempt + 1));
    }
    if (!verified) {
      throw new Error(`Published content not found for ${collectionId}:${locale}`);
    }
    report.publishedVerified += 1;
    contents[locale].published = verified;
  }

  report.fields += group.length;
  report.namespacesDetail.push({
    namespace,
    collectionId,
    fields: group.length,
    schemaId: schema.id,
    schemaAppId: schema.key.appId,
    contents,
  });

  console.log(`[${index + 1}/${namespaces.length}] ${collectionId}: ${group.length} campos OK`);
}

writeFileSync(".tmp/cms-seed-result.json", JSON.stringify(report, null, 2));
console.log(
  JSON.stringify(
    {
      namespaces: report.namespaces,
      fields: report.fields,
      collectionsCreated: report.collectionsCreated.length,
      collectionsReused: report.collectionsReused.length,
      fieldsAdded: report.fieldsAdded.length,
      itemsCreated: report.itemsCreated.length,
      itemsPatched: report.itemsPatched.length,
      schemasCreated: report.schemasCreated.length,
      contentsCreated: report.contentsCreated.length,
      publishedVerified: report.publishedVerified,
      missingEs: report.missingTranslations.es.length,
      missingIt: report.missingTranslations.it.length,
    },
    null,
    2,
  ),
);
