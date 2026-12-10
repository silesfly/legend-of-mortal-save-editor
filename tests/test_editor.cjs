'use strict';
/**
 * tests/test_editor.cjs
 *
 * Node test suite (node:test + node:assert/strict) for the codec / catalog /
 * editor-core modules of the Legend of Mortal save editor.
 *
 * Run with:   node --test tests/test_editor.cjs
 * Or:         node tests/test_editor.cjs   (standalone; exits 0 on pass)
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

let nrbf, catalogMod, editor;
try {
  nrbf       = require('../src/nrbf-codec.js');
  catalogMod = require('../src/catalog-data.js');
  editor     = require('../src/editor-core.js');
} catch (err) {
  console.error('FATAL: could not load editor modules:', err && err.message ? err.message : err);
  process.exit(1);
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const HANZI_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/g;
const KANA_RE  = /[\u3040-\u30FF]/g;

function getCatalog() {
  if (catalogMod.Catalog) return catalogMod.Catalog;
  if (catalogMod.catalog) return catalogMod.catalog;
  return catalogMod;
}

/* Call editor-core's validate() flexibly — it may be an exported function
 * or a per-state method.  Always returns a result object with `.ok`. */
function doValidate(state) {
  if (typeof editor.validate === 'function') {
    const r = editor.validate(state);
    if (r && typeof r === 'object' && 'ok' in r) return r;
  }
  if (typeof state.validate === 'function') {
    const r = state.validate();
    if (r && typeof r === 'object' && 'ok' in r) return r;
  }
  throw new Error('No validate() available on editor or state');
}

function doDiff(state) {
  if (typeof editor.computeDiff === 'function') return editor.computeDiff(state);
  if (typeof state.computeDiff === 'function') return state.computeDiff();
  throw new Error('No computeDiff() available');
}

function doApplyPreset(state, name) {
  if (typeof editor.applyPreset === 'function') return editor.applyPreset(state, name);
  if (typeof state.applyPreset === 'function') return state.applyPreset(name);
  throw new Error('No applyPreset() available');
}

function doExport(state) {
  if (typeof editor.exportSave === 'function') return editor.exportSave(state);
  if (typeof state.exportSave === 'function') return state.exportSave();
  throw new Error('No exportSave() available');
}

/* Count how many entries are considered "unlocked" in a library payload. */
function countUnlocked(v) {
  if (v == null) return 0;
  if (Array.isArray(v)) {
    let count = 0;
    for (const item of v) {
      if (item === true) { count++; continue; }
      if (item && typeof item === 'object') {
        if (Number(item.count) > 0) { count++; continue; }
        if (item.unlocked === true) { count++; continue; }
        if (item.owned === true)    { count++; continue; }
      }
    }
    return count;
  }
  if (typeof v === 'number') return v;
  if (typeof v === 'object') {
    if (typeof v.unlocked === 'number') return v.unlocked;
    if (Array.isArray(v.unlocked)) return v.unlocked.filter(x => x === true).length;
    if (typeof v.count === 'number') return v.count;
    const ids = Object.keys(v);
    let count = 0;
    for (const k of ids) {
      if (v[k] === true) count++;
    }
    return count;
  }
  return 0;
}

/* ------------------------------------------------------------------ */
/* 1) Catalog integrity                                                */
/* ------------------------------------------------------------------ */

test('Catalog: sizes and language cleanliness', () => {
  const C = getCatalog();
  assert.ok(Array.isArray(C.stats),                    'Catalog.stats must be an array');
  assert.ok(Array.isArray(C.relationships),            'Catalog.relationships must be an array');
  assert.ok(Array.isArray(C.books),                    'Catalog.books must be an array');
  assert.ok(Array.isArray(C.library),                  'Catalog.library must be an array');

  assert.ok(C.stats.length         >= 55, 'stats.length ('        + C.stats.length         + ') >= 55');
  assert.ok(C.relationships.length >= 40, 'relationships.length ('+ C.relationships.length + ') >= 40');
  assert.ok(C.books.length         >= 100,'books.length ('        + C.books.length         + ') >= 100');
  assert.ok(C.library.length       >= 210,'library.length ('      + C.library.length       + ') >= 210');

  const blob = JSON.stringify(C);
  const hazhiMatches = blob.match(HANZI_RE) || [];
  const kanaMatches  = blob.match(KANA_RE)  || [];
  assert.equal(hazhiMatches.length, 0,
    'Catalog contains Hanzi characters (expected 0): ' + hazhiMatches.slice(0, 8).join(', '));
  assert.equal(kanaMatches.length, 0,
    'Catalog contains Kana characters (expected 0): '  + kanaMatches.slice(0, 8).join(', '));
  assert.equal(blob.includes('\u00ad'), false,
    'Catalog must not contain soft hyphen (U+00AD)');

  const lib20014 = C.library.find(x => String(x.id) === '20014');
  assert.equal(lib20014 && lib20014.name, '자야기군서',
    'v1.0.6001.2 Library #20014 name must be 자야기군서');
  const sp2002 = C.specialItems.find(x => String(x.id) === '2002');
  assert.equal(sp2002 && sp2002.name, '공동 마갈락',
    'v1.0.6001.2 SpecialItem #2002 name must be 공동 마갈락');
  const sp1008 = C.specialItems.find(x => String(x.id) === '1008');
  assert.ok(Array.isArray(C.saveTagGroups) && C.saveTagGroups.length === 7, 'saveTagGroups must have 7 official groups');
  assert.ok(Array.isArray(C.saveTags) && C.saveTags.length === 78, 'saveTags must have 78 official tags');
  assert.equal(C.meta && C.meta.gameVersion, '1.0.6001.4', 'Catalog meta.gameVersion must be 1.0.6001.4');
  assert.equal(C.meta && C.meta.maxTagCount, 10, 'Catalog meta.maxTagCount must be 10');
  const t2103 = (C.talents || []).find((x) => x.id === '2103');
  assert.ok(t2103 && String(t2103.desc || '').includes('축기 1 이상'), 'Talent #2103 일지신통 must reflect v1.0.6001.3+ 축기 1 이상');
  assert.ok(sp1008 && String(sp1008.desc || '').includes('낡은 종이 한 장'),
    'v1.0.6001.2 SpecialItem #1008 desc must mention 낡은 종이 한 장');
});

/* ------------------------------------------------------------------ */
/* 2) Synthetic GameSave round-trip + presets + validation             */
/* ------------------------------------------------------------------ */

test('GameSave: demo bytes, presets, export, reload, validation', () => {
  const raw = editor.createDemoSaveBytes('GameSave');
  assert.ok(raw && (Buffer.isBuffer(raw) || raw instanceof Uint8Array),
    'createDemoSaveBytes("GameSave") must return a Buffer/Uint8Array');

  const state = editor.loadSaveBuffer(raw);
  assert.equal(state.kind, 'GameSave', 'kind must be "GameSave"');
  assert.equal(doValidate(state).ok, true, 'fresh GameSave must validate');

  const presets = [
    'rich_start',
    'hero_all_100',
    'martial_master',
    'tangmen_prosperity',
    'full_favorability',
  ];
  for (const name of presets) {
    doApplyPreset(state, name);
    const diff = doDiff(state);
    assert.ok(Array.isArray(diff) && diff.length > 0,
      'computeDiff after preset "' + name + '" should be non-empty');
    assert.equal(doValidate(state).ok, true,
      'state must still validate after preset "' + name + '"');
  }

  const outBytes = doExport(state);
  assert.ok(outBytes && (Buffer.isBuffer(outBytes) || outBytes instanceof Uint8Array),
    'exportSave() must return a Buffer/Uint8Array');

  const reloaded = editor.loadSaveBuffer(outBytes);
  assert.equal(reloaded.kind, 'GameSave');
  const getStat = (st, key) => (st.stats || []).find(s => s.key === key);
  assert.equal(getStat(reloaded, 'money')?.value, 99999, 'money stat must be 99999 after rich_start preset');
  assert.equal(doValidate(reloaded).ok, true, 'reloaded save must validate');

  /* --- negative stats => invalid --- */
  {
    const bad = editor.loadSaveBuffer(outBytes);
    const m = getStat(bad, 'money');
    assert.ok(m, 'GameSave must have money stat');
    m.value = -1;
    assert.equal(doValidate(bad).ok, false, 'negative value in money stat must fail validate');
  }

  /* --- out-of-range assets --- */
  {
    const bad = editor.loadSaveBuffer(outBytes);
    const a = getStat(bad, 'assets');
    assert.ok(a, 'GameSave must have assets stat');
    a.value = 100000;
    assert.equal(doValidate(bad).ok, false, 'assets = 100000 (out of range) must fail validate');
  }

  /* --- out-of-range contribution --- */
  {
    const bad = editor.loadSaveBuffer(outBytes);
    let c = getStat(bad, 'contribution');
    if (!c) { c = { key: 'contribution', value: -250, name: '공헌도' }; bad.stats.push(c); }
    else c.value = -250;
    assert.equal(doValidate(bad).ok, false, 'contribution = -250 (out of range) must fail validate');
  }
});

/* ------------------------------------------------------------------ */
/* 3) Synthetic UniverseSave library unlock                            */
/* ------------------------------------------------------------------ */

test('UniverseSave: unlock_all_library produces >= 210 unlocked items', () => {
  const raw = editor.createDemoSaveBytes('UniverseSave');
  assert.ok(raw && (Buffer.isBuffer(raw) || raw instanceof Uint8Array),
    'createDemoSaveBytes("UniverseSave") must return a Buffer/Uint8Array');

  let state = editor.loadSaveBuffer(raw);
  assert.equal(state.kind, 'UniverseSave', 'kind must be "UniverseSave"');

  doApplyPreset(state, 'unlock_all_library');

  const outBytes = doExport(state);
  state = editor.loadSaveBuffer(outBytes);
  assert.equal(state.kind, 'UniverseSave');

  const libs = ['library1', 'library2', 'library3', 'library4'];
  let total = 0;
  for (const key of libs) {
    total += countUnlocked((state.universe && state.universe[key]) || []);
  }
  assert.ok(total >= 210,
    'Total unlocked items across library1..library4 (' + total + ') must be >= 210');
});

/* ------------------------------------------------------------------ */
/* 4) Real saves regression (if fixture directory exists)              */
/* ------------------------------------------------------------------ */

const REAL_DIR = '/tmp/lom_real_saves_ro';

test('Real saves: parseNrbf -> serializeNrbf byte-identical + round-trip', (t) => {
  if (!fs.existsSync(REAL_DIR)) {
    t.skip('fixture directory ' + REAL_DIR + ' not present');
    return;
  }
  const entries = fs.readdirSync(REAL_DIR).filter(f => f.toLowerCase().endsWith('.dat'));
  if (entries.length === 0) {
    t.skip('no *.dat saves found in ' + REAL_DIR);
    return;
  }

  for (const name of entries) {
    const full = path.join(REAL_DIR, name);
    const original = fs.readFileSync(full);

    /* --- NRBF byte-identical up to streamEndOffset --- */
    const doc = nrbf.parseNrbf(original);
    assert.ok(doc && typeof doc === 'object', name + ': parseNrbf must return a document');
    const end = (typeof doc.streamEndOffset === 'number') ? doc.streamEndOffset : original.length;
    const reencoded = nrbf.serializeNrbf(doc);
    const a = Buffer.from(original.slice(0, end));
    const b = Buffer.from(reencoded.slice(0, end));
    assert.equal(a.length, b.length, name + ': re-encoded length (up to streamEndOffset) mismatch');
    assert.ok(a.equals(b),
      name + ': serializeNrbf(parseNrbf(x)) must be byte-identical up to streamEndOffset');

    /* --- semantic round-trip through editor-core --- */
    const state1 = editor.loadSaveBuffer(original);
    const out    = doExport(state1);
    const state2 = editor.loadSaveBuffer(out);
    assert.equal(state2.kind, state1.kind,
      name + ': kind must survive load->export->load');
    assert.equal(doValidate(state2).ok, true,
      name + ': re-loaded state must validate');
  }

  /* --- edited round-trip across all 4 save formats on real saves --- */
  const formatChecks = [
    ['Save_001.dat', (s) => { doApplyPreset(s, 'rich_start'); }, (s2) => assert.equal(s2.stats.find(x => x.key === 'money')?.value, 99999)],
    ['Save_auto.dat', (s) => { doApplyPreset(s, 'rich_start'); }, (s2) => assert.equal(s2.stats.find(x => x.key === 'money')?.value, 99999)],
    ['Legend_001.dat', (s) => { s.legend.endKey = '999'; }, (s2) => assert.equal(s2.legend.endKey, '999')],
    ['Save_universe.dat', (s) => { doApplyPreset(s, 'unlock_all_library'); }, (s2) => assert.ok(countUnlocked(s2.universe.library2) >= 60)],
  ];
  for (const [fname, mutFn, verifyFn] of formatChecks) {
    const fp = path.join(REAL_DIR, fname);
    if (!fs.existsSync(fp)) continue;
    const s = editor.loadSaveBuffer(fs.readFileSync(fp), fname);
    mutFn(s);
    const s2 = editor.loadSaveBuffer(doExport(s), fname);
    assert.equal(doValidate(s2).ok, true, fname + ': edited state must validate');
    verifyFn(s2);
  }
});


test('v1.0.6001.4 Tags: GameSave & LegendSave roundtrip, diff, and max-10 guard', () => {
  const gsBytes = editor.createDemoSaveBytes('GameSave');
  const gs = editor.loadSaveBuffer(gsBytes, 'Save_100.dat');
  assert.deepEqual(gs.tags, ['sister1', 'event1']);
  gs.tags = ['sister1', 'girl7', 'event11'];
  const diff = doDiff(gs);
  assert.ok(diff.some((d) => d.section === '꼬리표' && d.key === 'Tags'), 'Tags change must appear in diff');
  assert.equal(doValidate(gs).ok, true);
  const gsOut = doExport(gs);
  const gsReloaded = editor.loadSaveBuffer(gsOut, 'Save_100.dat');
  assert.deepEqual(gsReloaded.tags, ['sister1', 'girl7', 'event11']);

  // >10 tags must fail validation
  const bad = editor.loadSaveBuffer(gsBytes, 'Save_100.dat');
  bad.tags = ['t1', 't2', 't3', 't4', 't5', 't6', 't7', 't8', 't9', 't10', 't11'];
  assert.equal(doValidate(bad).ok, false, '11 tags must fail validate()');

  // LegendSave tags roundtrip
  const lsBytes = editor.createDemoSaveBytes('LegendSave');
  const ls = editor.loadSaveBuffer(lsBytes, 'Legend_060.dat');
  assert.equal(ls.kind, 'LegendSave');
  assert.deepEqual(ls.tags, ['end', 'girl7']);
  ls.tags = ['end', 'girl4', 'lock'];
  const lsOut = doExport(ls);
  const lsReloaded = editor.loadSaveBuffer(lsOut, 'Legend_060.dat');
  assert.deepEqual(lsReloaded.tags, ['end', 'girl4', 'lock']);
});


test('v1.0.6001.4 NRBF edge cases: shared string element & ClassWithId metadata isolation', () => {
  const codec = nrbf;
  const REC = codec.REC;

  // Case 1: another field holds MemberReference to a BinaryObjectString inside Tags._items
  const lsBytes = editor.createDemoSaveBytes('LegendSave');
  const doc1 = codec.parseNrbf(lsBytes);
  const root1 = doc1.byId[doc1.header.rootId];
  const tagsList1 = codec.resolveRef(doc1, codec.getObjFields(doc1, root1).Tags);
  const tagsArr1 = codec.resolveRef(doc1, codec.getObjFields(doc1, tagsList1)._items);
  const firstTagStr = tagsArr1.elements.find((el) => el && el.recordType === REC.BinaryObjectString);
  assert.ok(firstTagStr && firstTagStr.objectId, 'demo LegendSave must have BinaryObjectString tag');
  const sharedTagText = firstTagStr.value;
  // Point EndKey to the exact same BinaryObjectString via MemberReference
  const endKeyIdx = root1.classInfo.memberNames.findIndex((n) => (typeof n === 'string' ? n : n.value) === 'EndKey');
  assert.ok(endKeyIdx >= 0);
  root1.memberValues[endKeyIdx] = { recordType: REC.MemberReference, kind: 'ref', idRef: firstTagStr.objectId };
  const seededBytes = codec.serializeNrbf(doc1);

  // Now edit Tags via setStringListField (removing sharedTagText from Tags)
  const doc1b = codec.parseNrbf(seededBytes);
  const root1b = doc1b.byId[doc1b.header.rootId];
  codec.setStringListField(doc1b, root1b, 'Tags', ['lock']);
  const editedBytes1 = codec.serializeNrbf(doc1b);
  const doc1c = codec.parseNrbf(editedBytes1);
  const root1c = doc1c.byId[doc1c.header.rootId];
  assert.deepEqual(codec.getStringList(doc1c, codec.getObjFields(doc1c, root1c).Tags), ['lock']);
  const endKeyVal = codec.resolveRef(doc1c, codec.getObjFields(doc1c, root1c).EndKey);
  assert.equal(endKeyVal && endKeyVal.value, sharedTagText, 'shared string MemberReference must remain resolvable');

  // Case 2a & 2b: pre-v1.0.6001.3 ClassWithMembersAndTypes (no Tags) + sibling ClassWithId
  function buildPre60013Pair() {
    const baseDoc = codec.parseNrbf(editor.createDemoSaveBytes('LegendSave'));
    const baseRoot = baseDoc.byId[baseDoc.header.rootId];
    const tIdx = baseRoot.classInfo.memberNames.findIndex((n) => (typeof n === 'string' ? n : n.value) === 'Tags');
    assert.ok(tIdx >= 0);
    // Strip Tags from schema + values to simulate pre-v1.0.6001.3 LegendSave
    baseRoot.classInfo.memberNames.splice(tIdx, 1);
    baseRoot.classInfo.memberCount = baseRoot.classInfo.memberNames.length;
    baseRoot.memberTypeInfo.binaryTypes.splice(tIdx, 1);
    baseRoot.memberTypeInfo.additionalInfos.splice(tIdx, 1);
    baseRoot.memberValues.splice(tIdx, 1);

    // Add a sibling ClassWithId referencing baseRoot.objectId
    const sibOid = codec.nextObjectId(baseDoc);
    const sibRec = {
      recordType: REC.ClassWithId,
      kind: 'object',
      objectId: sibOid,
      metadataId: baseRoot.objectId,
      memberValues: baseRoot.memberValues.map((v) => Object.assign({}, v))
    };
    baseDoc.byId[sibOid] = sibRec;
    // Insert right before MessageEnd
    baseDoc.records.splice(baseDoc.records.length - 1, 0, sibRec);
    return { bytes: codec.serializeNrbf(baseDoc), primaryId: baseRoot.objectId, siblingId: sibOid };
  }

  // Case 2a: append Tags to primary ClassWithMembersAndTypes -> sibling ClassWithId must NOT be corrupted
  const pairA = buildPre60013Pair();
  const docA = codec.parseNrbf(pairA.bytes);
  codec.setStringListField(docA, docA.byId[pairA.primaryId], 'Tags', ['girl7']);
  const bytesA = codec.serializeNrbf(docA);
  const docA2 = codec.parseNrbf(bytesA);
  assert.deepEqual(codec.getStringList(docA2, codec.getObjFields(docA2, docA2.byId[pairA.primaryId]).Tags), ['girl7']);
  assert.equal(codec.getObjFields(docA2, docA2.byId[pairA.siblingId]).Tags, undefined, 'sibling must keep pre-6001.3 schema');

  // Case 2b: append Tags directly to sibling ClassWithId -> target promoted independently, primary untouched
  const pairB = buildPre60013Pair();
  const docB = codec.parseNrbf(pairB.bytes);
  codec.setStringListField(docB, docB.byId[pairB.siblingId], 'Tags', ['girl4']);
  const bytesB = codec.serializeNrbf(docB);
  const docB2 = codec.parseNrbf(bytesB);
  assert.deepEqual(codec.getStringList(docB2, codec.getObjFields(docB2, docB2.byId[pairB.siblingId]).Tags), ['girl4']);
  assert.equal(codec.getObjFields(docB2, docB2.byId[pairB.primaryId]).Tags, undefined, 'primary template must stay untouched');
});


test('v1.0.6001.4 NRBF inline edge cases: inline _items array & inline shared List<string>', () => {
  const codec = nrbf;
  const REC = codec.REC;

  // Case A: Tags._items is an INLINE ArraySingleString (removed from top-level records)
  // and EndKey references a BinaryObjectString defined inside that inline array.
  const docA = codec.parseNrbf(editor.createDemoSaveBytes('LegendSave'));
  const rootA = docA.byId[docA.header.rootId];
  const tagsListA = codec.resolveRef(docA, codec.getObjFields(docA, rootA).Tags);
  const tagsArrA = codec.resolveRef(docA, codec.getObjFields(docA, tagsListA)._items);
  const firstStrA = tagsArrA.elements.find((el) => el && el.recordType === REC.BinaryObjectString);
  const sharedTextA = firstStrA.value;
  // Move tagsArrA inline into tagsListA._items
  docA.records = docA.records.filter((r) => r !== tagsArrA);
  const itemsIdxA = tagsListA.classInfo.memberNames.findIndex((n) => (typeof n === 'string' ? n : n.value) === '_items');
  tagsListA.memberValues[itemsIdxA] = tagsArrA;
  const ekIdxA = rootA.classInfo.memberNames.findIndex((n) => (typeof n === 'string' ? n : n.value) === 'EndKey');
  rootA.memberValues[ekIdxA] = { recordType: REC.MemberReference, kind: 'ref', idRef: firstStrA.objectId };
  const seededA = codec.serializeNrbf(docA);

  const docA2 = codec.parseNrbf(seededA);
  const rootA2 = docA2.byId[docA2.header.rootId];
  codec.setStringListField(docA2, rootA2, 'Tags', ['lock']);
  const editedA = codec.serializeNrbf(docA2);
  const docA3 = codec.parseNrbf(editedA);
  const rootA3 = docA3.byId[docA3.header.rootId];
  assert.deepEqual(codec.getStringList(docA3, codec.getObjFields(docA3, rootA3).Tags), ['lock']);
  assert.equal(codec.resolveRef(docA3, codec.getObjFields(docA3, rootA3).EndKey).value, sharedTextA);

  // Case B: Tags itself is an INLINE List<string> referenced by another field via MemberReference
  const docB = codec.parseNrbf(editor.createDemoSaveBytes('LegendSave'));
  const rootB = docB.byId[docB.header.rootId];
  const tagsListB = codec.resolveRef(docB, codec.getObjFields(docB, rootB).Tags);
  const origTagsB = codec.getStringList(docB, tagsListB).slice();
  // Move tagsListB inline into rootB.Tags
  docB.records = docB.records.filter((r) => r !== tagsListB);
  const tagsIdxB = rootB.classInfo.memberNames.findIndex((n) => (typeof n === 'string' ? n : n.value) === 'Tags');
  rootB.memberValues[tagsIdxB] = tagsListB;
  // Add an alias field pointing to tagsListB.objectId via MemberReference
  rootB.classInfo.memberNames.push({ raw: null, value: 'AliasTags' });
  rootB.classInfo.memberCount = rootB.classInfo.memberNames.length;
  rootB.memberTypeInfo.binaryTypes.push(codec.BT.SystemClass);
  rootB.memberTypeInfo.additionalInfos.push({ className: { raw: null, value: codec.STRING_LIST_CLS } });
  rootB.memberValues.push({ recordType: REC.MemberReference, kind: 'ref', idRef: tagsListB.objectId });
  const seededB = codec.serializeNrbf(docB);

  const docB2 = codec.parseNrbf(seededB);
  const rootB2 = docB2.byId[docB2.header.rootId];
  codec.setStringListField(docB2, rootB2, 'Tags', ['girl7']);
  const editedB = codec.serializeNrbf(docB2);
  const docB3 = codec.parseNrbf(editedB);
  const rootB3 = docB3.byId[docB3.header.rootId];
  assert.deepEqual(codec.getStringList(docB3, codec.getObjFields(docB3, rootB3).Tags), ['girl7']);
  assert.deepEqual(codec.getStringList(docB3, codec.getObjFields(docB3, rootB3).AliasTags), origTagsB, 'aliased inline List<string> must stay intact');
});
