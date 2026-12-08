import { departments, EVENT_DAY, EVENT_NAME, externalSeiinGroups, groups, periods, PREVIOUS_DAY, type PeriodKey } from "./master";
import { PDFDocument, rgb } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";

type Env = { DB: D1Database; MASTERS?: Fetcher; ASSETS?: Fetcher };

type Fellowship = {
  id: number;
  code: string;
  name: string;
  short_name: string;
  active: number;
  sort_order: number;
  updated_at: string;
};

const html = String.raw;

const referenceDocuments = [
  { eventKey: "31", eventLabel: "第31回八大明王護摩供", year: "2026年", category: "売上報告書", title: "第31回八大明王護摩供売上報告書(最終版)", href: "/reference/31-sales-final.pdf" },
  { eventKey: "31", eventLabel: "第31回八大明王護摩供", year: "2026年", category: "売上報告書", title: "第31回八大明王護摩供売上報告書(代理奉納・在庫)", href: "/reference/31-sales-dairi-zaiko.pdf" },
  { eventKey: "31", eventLabel: "第31回八大明王護摩供", year: "2026年", category: "代理奉納報告書", title: "第31回八大明王護摩供代理奉納報告書(三會龍華之御柱)", href: "/reference/31-dairi-sangae.pdf" },
  { eventKey: "31", eventLabel: "第31回八大明王護摩供", year: "2026年", category: "代理奉納報告書", title: "第31回八大明王護摩供代理奉納報告書(三期滅劫之霊木)", href: "/reference/31-dairi-sanmi.pdf" },
  { eventKey: "31", eventLabel: "第31回八大明王護摩供", year: "2026年", category: "代理奉納報告書", title: "第31回八大明王護摩供代理奉納報告書(如意棒)", href: "/reference/31-dairi-nyoibou.pdf" },
  { eventKey: "31", eventLabel: "第31回八大明王護摩供", year: "2026年", category: "代理奉納報告書", title: "第31回八大明王護摩供代理奉納報告書(大護摩板)", href: "/reference/31-dairi-oogomaita.pdf" },
  { eventKey: "31", eventLabel: "第31回八大明王護摩供", year: "2026年", category: "代理奉納報告書", title: "第31回八大明王護摩供代理奉納報告書(幟)", href: "/reference/31-dairi-nobori.pdf" },
  { eventKey: "31", eventLabel: "第31回八大明王護摩供", year: "2026年", category: "収支報告書", title: "第31回八大明王護摩供収支報告書", href: "/reference/31-balance-report.pdf" }
];

function json(data: unknown, init?: ResponseInit) {
  return new Response(JSON.stringify(data), {
    ...init,
    headers: { "content-type": "application/json; charset=utf-8", ...(init?.headers || {}) }
  });
}

async function readBody(request: Request) {
  return await request.json<Record<string, any>>();
}

function badRequest(message: string) {
  return json({ error: message }, { status: 400 });
}

async function recruitment(db: D1Database, request: Request, id = 0) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS recruitment_posts (id INTEGER PRIMARY KEY AUTOINCREMENT, content TEXT NOT NULL, closed INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, department TEXT NOT NULL DEFAULT '')`).run();
  if (request.method === "DELETE" && id > 0) {
    const result = await db.prepare("DELETE FROM recruitment_posts WHERE id = ?").bind(id).run();
    if (!result.meta.changes) return badRequest("募集が見つかりません");
    return json({ ok: true });
  }
  if (request.method === "GET") {
    const rows = await db.prepare("SELECT id, department, content, closed FROM recruitment_posts ORDER BY closed, updated_at DESC, id DESC").all();
    return json(rows.results || []);
  }
  if (request.method === "POST") {
    const body = await readBody(request);
    const content = asText(body.content, 2000);
    const department = asText(body.department, 100);
    const id = Number(body.id || 0);
    if (!content) return badRequest("募集内容を入力してください");
    if (id) {
      const result = await db.prepare("UPDATE recruitment_posts SET department = ?, content = ?, closed = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(department, content, body.closed ? 1 : 0, id).run();
      if (!result.meta.changes) return badRequest("募集が見つかりません");
    } else {
      await db.prepare("INSERT INTO recruitment_posts (department, content) VALUES (?, ?)").bind(department, content).run();
    }
    return json({ ok: true });
  }
  return new Response("許可されていません", { status: 405 });
}

async function referenceTable(db: D1Database) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS reference_uploads (id TEXT PRIMARY KEY, event_number INTEGER NOT NULL, category TEXT NOT NULL, title TEXT NOT NULL, pdf BLOB NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`).run();
}

async function referenceUploads(db: D1Database, request: Request, id: string | null) {
  await referenceTable(db);
  if (request.method === "GET" && id) {
    const row = await db.prepare("SELECT pdf FROM reference_uploads WHERE id = ?").bind(id).first<{pdf: ArrayBuffer}>();
    if (!row) return new Response("見つかりません", { status: 404 });
    return new Response(new Uint8Array(row.pdf), { headers: { "content-type": "application/pdf", "content-disposition": "inline", "x-content-type-options": "nosniff" } });
  }
  if (request.method === "GET") {
    const rows = await db.prepare("SELECT id, event_number, category, title FROM reference_uploads ORDER BY created_at, id").all();
    return json(rows.results || []);
  }
  if (request.method === "POST" && !id) {
    const form = await request.formData();
    const file = form.get("file");
    const event = Number(form.get("event_number"));
    const title = String(form.get("title") || "").trim().slice(0, 200);
    const category = String(form.get("category") || "").trim().slice(0, 100);
    if (!(file instanceof File) || !Number.isInteger(event) || event < 1 || event > 999 || !title || !category) return badRequest("回・分類・タイトル・PDFを入力してください");
    if (file.size > 1024 * 1024) return badRequest("PDFは1ファイル1MB以下にしてください");
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-") return badRequest("PDFファイルを選択してください");
    const newId = crypto.randomUUID();
    await db.prepare("INSERT INTO reference_uploads (id, event_number, category, title, pdf) VALUES (?, ?, ?, ?, ?)").bind(newId, event, category, title, bytes).run();
    return json({ id: newId });
  }
  return new Response("許可されていません", { status: 405 });
}

async function meetingAttachments(db: D1Database, request: Request, id: string | null) {
  await ensureMeetingMaterialsTables(db);
  await db.prepare(`CREATE TABLE IF NOT EXISTS meeting_attachments (id TEXT PRIMARY KEY, meeting_id INTEGER NOT NULL, title TEXT NOT NULL, pdf BLOB NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY (meeting_id) REFERENCES meetings(id))`).run();
  if (request.method === "GET" && id) {
    const row = await db.prepare("SELECT pdf FROM meeting_attachments WHERE id = ?").bind(id).first<{pdf: ArrayBuffer}>();
    if (!row) return new Response("見つかりません", { status: 404 });
    return new Response(new Uint8Array(row.pdf), { headers: { "content-type": "application/pdf", "content-disposition": "inline", "x-content-type-options": "nosniff" } });
  }
  if (request.method === "GET") {
    const meetingId = Number(new URL(request.url).searchParams.get("meeting_id"));
    if (!Number.isSafeInteger(meetingId) || meetingId < 1) return badRequest("会議を選択してください");
    const rows = await db.prepare("SELECT id, title FROM meeting_attachments WHERE meeting_id = ? ORDER BY created_at, id").bind(meetingId).all();
    return json(rows.results || []);
  }
  if (request.method === "POST" && !id) {
    const form = await request.formData();
    const file = form.get("file");
    const meetingId = Number(form.get("meeting_id"));
    const title = String(form.get("title") || "").trim().slice(0, 200);
    if (!(file instanceof File) || !Number.isSafeInteger(meetingId) || meetingId < 1 || !title) return badRequest("会議・タイトル・PDFを入力してください");
    if (!await db.prepare("SELECT id FROM meetings WHERE id = ? AND active = 1").bind(meetingId).first()) return badRequest("会議が見つかりません");
    if (file.size > 1024 * 1024) return badRequest("PDFは1ファイル1MB以下にしてください");
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-") return badRequest("PDFファイルを選択してください");
    const newId = crypto.randomUUID();
    await db.prepare("INSERT INTO meeting_attachments (id, meeting_id, title, pdf) VALUES (?, ?, ?, ?)").bind(newId, meetingId, title, bytes).run();
    return json({ id: newId });
  }
  return new Response("許可されていません", { status: 405 });
}

function pdfText(value: unknown, maxLength = 2000) {
  const text = String(value || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  return text.length > maxLength ? text.slice(0, maxLength) : text;
}

function pdfFileName(value: unknown) {
  const name = pdfText(value, 120).replace(/[\\/:*?"<>|]/g, "_").replace(/\s+/g, "_") || "hachidai.pdf";
  return name.endsWith(".pdf") ? name : `${name}.pdf`;
}

function wrapPdfText(text: string, font: any, size: number, maxWidth: number) {
  const lines: string[] = [];
  for (const sourceLine of String(text || "").split("\n")) {
    let line = "";
    for (const char of Array.from(sourceLine)) {
      const test = line + char;
      if (line && font.widthOfTextAtSize(test, size) > maxWidth) {
        lines.push(line);
        line = char;
      } else {
        line = test;
      }
    }
    lines.push(line);
  }
  return lines.length ? lines : [""];
}

async function downloadPdf(env: Env, request: Request, body: Record<string, any>) {
  const title = pdfText(body.title, 160) || EVENT_NAME;
  const filename = pdfFileName(body.filename || title);
  const columns = Array.isArray(body.columns) ? body.columns.map((v: unknown) => pdfText(v, 80)).filter(Boolean) : [];
  const rows = Array.isArray(body.rows) ? body.rows.map((row: unknown) => Array.isArray(row) ? row.map(cell => pdfText(cell, 1200)) : []) : [];
  if (!columns.length || !rows.length) return badRequest("PDFにする表が見つかりません");

  const fontUrl = new URL("/fonts/KaiseiDecol-Regular.ttf", request.url);
  const fontRes = env.ASSETS ? await env.ASSETS.fetch(fontUrl) : null;
  if (!fontRes?.ok) return badRequest("PDF用フォントが見つかりません");
  const fontBytes = await fontRes.arrayBuffer();

  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(fontBytes);
  const pageSize: [number, number] = [595.28, 841.89];
  const margin = 28;
  const titleSize = 14;
  const fontSize = columns.length >= 7 ? 7.6 : 9;
  const headerSize = columns.length >= 7 ? 8 : 9;
  const lineGap = 2;
  const cellPad = 4;
  const usableWidth = pageSize[0] - margin * 2;
  const colWidths = columns.map((_, index) => {
    if (columns.length >= 7) {
      if (index === 0) return usableWidth * 0.13;
      if (index === 1) return usableWidth * 0.15;
      if (index === columns.length - 1) return usableWidth * 0.2;
      return (usableWidth * 0.52) / Math.max(1, columns.length - 3);
    }
    if (columns.length === 4) return [46, 70, 230, usableWidth - 346][index] || usableWidth / columns.length;
    return usableWidth / columns.length;
  });

  let page = pdf.addPage(pageSize);
  let y = pageSize[1] - margin;

  const drawTitle = () => {
    const width = font.widthOfTextAtSize(title, titleSize);
    page.drawText(title, { x: (pageSize[0] - width) / 2, y, size: titleSize, font, color: rgb(0, 0, 0) });
    y -= 22;
  };
  const addPage = () => {
    page = pdf.addPage(pageSize);
    y = pageSize[1] - margin;
    drawTitle();
    drawRow(columns, true);
  };
  const drawCell = (text: string, x: number, top: number, width: number, height: number, size: number, bold = false) => {
    const lines = wrapPdfText(text, font, size, width - cellPad * 2);
    lines.forEach((line, i) => {
      page.drawText(line, { x: x + cellPad, y: top - cellPad - size - i * (size + lineGap), size, font, color: rgb(0, 0, 0) });
    });
  };
  const rowHeight = (cells: string[], size: number) => Math.max(22, ...cells.map((cell, i) => wrapPdfText(cell, font, size, colWidths[i] - cellPad * 2).length * (size + lineGap) + cellPad * 2 + 2));
  function drawRow(cells: string[], header = false) {
    const size = header ? headerSize : fontSize;
    const height = rowHeight(cells, size);
    if (y - height < margin) addPage();
    const top = y;
    let x = margin;
    cells.forEach((cell, i) => {
      const width = colWidths[i] || 40;
      page.drawRectangle({ x, y: top - height, width, height, borderColor: rgb(0, 0, 0), borderWidth: header ? 0.9 : 0.6 });
      drawCell(cell, x, top, width, height, size, header);
      x += width;
    });
    y -= height;
  }

  drawTitle();
  drawRow(columns, true);
  rows.forEach(row => drawRow(columns.map((_, i) => row[i] || ""), false));

  const bytes = await pdf.save();
  const bodyBytes = new Uint8Array(bytes);
  return new Response(bodyBytes.buffer, {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`
    }
  });
}

function asText(value: unknown, maxLength = 200) {
  const text = String(value || "").trim();
  return text.length > maxLength ? text.slice(0, maxLength) : text;
}

function asNonNegativeInt(value: unknown) {
  const n = Number(value || 0);
  return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
}

function optionalEnum(value: unknown, allowed: readonly string[]) {
  const text = String(value || "");
  return allowed.includes(text) ? text : null;
}

function requiredEnum(value: unknown, allowed: readonly string[], fallback: string) {
  const text = String(value || "");
  return allowed.includes(text) ? text : fallback;
}

function isPeriodKey(value: unknown): value is PeriodKey {
  return periods.some(period => period.key === value);
}

function departmentFor(key: unknown) {
  return departments.find(dept => dept.key === key);
}

function departmentLabelForKey(key: unknown) {
  const text = String(key || "");
  return departmentFor(text)?.label || text.split(":").pop() || text;
}

function departmentKeyFor(period: PeriodKey, label: string) {
  return `${period}:${label}`;
}

function isDepartmentKeyForLabel(key: unknown, label: string) {
  return String(key || "").endsWith(`:${label}`);
}

function isParticipationOnlyRequest(request: { department_key?: unknown }) {
  return isDepartmentKeyForLabel(request.department_key, "参加のみ");
}

function isNariRequest(request: { department_key?: unknown }) {
  return isDepartmentKeyForLabel(request.department_key, "鳴り護摩");
}

function isUndecidedRequest(request: { department_key?: unknown }) {
  return isDepartmentKeyForLabel(request.department_key, "未定");
}

async function denokaiExists(db: D1Database, id: number) {
  if (!id) return false;
  const row = await db.prepare(`SELECT id FROM denokai WHERE id = ?`).bind(id).first();
  return !!row;
}

function isFellowship(value: unknown): value is Fellowship {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return Number.isInteger(row.id)
    && typeof row.code === "string"
    && typeof row.name === "string"
    && typeof row.short_name === "string"
    && Number.isInteger(row.active)
    && Number.isInteger(row.sort_order)
    && typeof row.updated_at === "string";
}

async function fetchMasterFellowships(env: Env) {
  if (!env.MASTERS) throw new Error("共通マスタの接続設定がありません");
  const response = await env.MASTERS.fetch("https://osystem-masters/api/fellowships");
  if (!response.ok) throw new Error(`共通マスタの取得に失敗しました (${response.status})`);
  const body = await response.json() as { fellowships?: unknown };
  if (!Array.isArray(body.fellowships) || !body.fellowships.every(isFellowship)) {
    throw new Error("共通マスタの応答形式が不正です");
  }
  return body.fellowships;
}

async function masterSyncStatus(db: D1Database) {
  const rows = await db.prepare(`
    SELECT id, name, master_fellowship_id, code, master_name, short_name, active, master_updated_at
    FROM denokai
    ORDER BY sort_order, id
  `).all();
  return json(rows.results || []);
}

async function syncMasterFellowships(db: D1Database, env: Env) {
  let fellowships: Fellowship[];
  try {
    fellowships = await fetchMasterFellowships(env);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "共通マスタの取得に失敗しました" }, { status: 502 });
  }
  const local = await db.prepare(`
    SELECT id, master_fellowship_id
    FROM denokai
    WHERE master_fellowship_id IS NOT NULL
    ORDER BY id
  `).all();
  const masterById = new Map(fellowships.map(row => [row.id, row]));
  const missing = (local.results || []).filter((row: any) => !masterById.has(Number(row.master_fellowship_id)));
  if (missing.length) return json({ error: "共通マスタに対応する伝道会が見つかりません", missing }, { status: 409 });

  await db.batch((local.results || []).map((row: any) => {
    const fellowship = masterById.get(Number(row.master_fellowship_id))!;
    return db.prepare(`
      UPDATE denokai
      SET name = ?, code = ?, master_name = ?, short_name = ?, active = ?, sort_order = ?, master_updated_at = ?
      WHERE id = ?
    `).bind(
      fellowship.short_name,
      fellowship.code,
      fellowship.name,
      fellowship.short_name,
      fellowship.active,
      fellowship.sort_order,
      fellowship.updated_at,
      row.id
    );
  }));
  return json({ ok: true, synced: (local.results || []).length });
}

const aggregationItemKeys = new Set([
  "tokudo_target",
  "tokudo_total",
  "tenchi_total",
  "hachidai_total",
  "other_total",
  "sangae_total",
  "sanmi_total",
  "nyoibou_total",
  "myouou_fuda_target",
  "myouou_fuda_total",
  "shouzai_dama_target",
  "shouzai_dama_total",
  "fuda_target",
  "fuda_total",
  "water_target",
  "water_total"
]);

const lockedAggregationTargetTotals: Record<string, string> = {
  tokudo_target: "tokudo_total",
  myouou_fuda_target: "myouou_fuda_total",
  shouzai_dama_target: "shouzai_dama_total",
  fuda_target: "fuda_total",
  water_target: "water_total"
};

async function listParticipants(db: D1Database) {
  const rows = await db.prepare(`
    SELECT p.id, p.name, p.executive_committee, d.name AS denokai_name
    FROM participants p
    JOIN denokai d ON d.id = p.denokai_id
    ORDER BY d.sort_order, p.id DESC
  `).all();
  const entries = await db.prepare(`SELECT * FROM participant_period_entries ORDER BY id`).all();
  const requests = await db.prepare(`SELECT * FROM department_requests ORDER BY id`).all();
  return (rows.results || []).map((p: any) => ({
    ...p,
    entries: (entries.results || []).filter((e: any) => e.participant_id === p.id),
    requests: (requests.results || []).filter((r: any) => r.participant_id === p.id)
  }));
}

async function saveParticipant(db: D1Database, body: Record<string, any>) {
  const id = Number(body.id || 0);
  const denokaiId = Number(body.denokai_id || 1);
  const name = asText(body.name, 100);
  const executiveCommittee = body.executive_committee ? 1 : 0;
  if (!name) return badRequest("氏名を入力してください");
  if (!await denokaiExists(db, denokaiId)) return badRequest("伝道会が見つかりません");
  if (id) {
    const existing = await db.prepare(`SELECT id FROM participants WHERE id = ?`).bind(id).first();
    if (!existing) return badRequest("参加者が見つかりません");
  }
  const requestRows = [];
  for (const req of body.requests || []) {
    const period = String(req.period || "");
    const dept = departmentFor(req.department_key);
    if (!isPeriodKey(period) || !dept || dept.period !== period) return badRequest("部署指定が不正です");
    requestRows.push({
      period,
      departmentKey: dept.key,
      option1: asText(req.option1, 120),
      option2: asText(req.option2, 120),
      note: asText(req.note, 200)
    });
  }

  const participantId = id || Number((await db.prepare(
    `INSERT INTO participants (denokai_id, name, executive_committee) VALUES (?, ?, ?) RETURNING id`
  ).bind(denokaiId, name, executiveCommittee).first())?.id);

  if (id) {
    await db.prepare(`UPDATE participants SET denokai_id = ?, name = ?, executive_committee = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
      .bind(denokaiId, name, executiveCommittee, id).run();
    await db.prepare(`DELETE FROM participant_period_entries WHERE participant_id = ?`).bind(id).run();
    await db.prepare(`DELETE FROM department_requests WHERE participant_id = ?`).bind(id).run();
  }

  const entries = body.entries || {};
  for (const period of periods) {
    const e = entries[period.key] || {};
    const transport = requiredEnum(e.transport, ["none", "driver", "passenger", "shuttle"], "none");
    await db.prepare(`
      INSERT INTO participant_period_entries (
        participant_id, period, participates, previous_lunch, previous_dinner, event_breakfast,
        event_lunch_count, sendan_tea_count, hotel_name, transport,
        shuttle_outbound, shuttle_outbound_station, shuttle_outbound_time_label,
        shuttle_return, shuttle_return_station, shuttle_return_time_label
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      participantId,
      period.key,
      e.participates ? 1 : 0,
      optionalEnum(e.previous_lunch, ["need", "none"]),
      optionalEnum(e.previous_dinner, ["need", "none"]),
      optionalEnum(e.event_breakfast, ["need", "none"]),
      asNonNegativeInt(e.event_lunch_count),
      asNonNegativeInt(e.sendan_tea_count),
      asText(e.hotel_name, 120),
      transport,
      e.shuttle_outbound ? 1 : 0,
      optionalEnum(e.shuttle_outbound_station, ["鴻巣", "北本"]),
      transport === "shuttle" ? asText(e.shuttle_outbound_time_label, 20) : "",
      e.shuttle_return ? 1 : 0,
      optionalEnum(e.shuttle_return_station, ["鴻巣", "北本"]),
      transport === "shuttle" ? asText(e.shuttle_return_time_label, 20) : ""
    ).run();
  }

  for (const req of requestRows) {
    await db.prepare(`
      INSERT INTO department_requests (participant_id, period, department_key, option1, option2, note)
      VALUES (?, ?, ?, ?, ?, ?)
    `).bind(participantId, req.period, req.departmentKey, req.option1, req.option2, req.note).run();
  }

  return json({ ok: true, id: participantId });
}

async function deleteParticipant(db: D1Database, id: number) {
  await db.prepare(`DELETE FROM nari_assignment_members WHERE participant_id = ?`).bind(id).run();
  await db.prepare(`DELETE FROM staff_assignment_members WHERE participant_id = ?`).bind(id).run();
  await db.prepare(`DELETE FROM participants WHERE id = ?`).bind(id).run();
  return json({ ok: true });
}

async function clearUndecided(db: D1Database, body: Record<string, any>) {
  const participantId = Number(body.participant_id || 0);
  const period = String(body.period || "");
  if (!participantId || !isPeriodKey(period)) return badRequest("未定を解除できませんでした");
  await db.prepare(`
    DELETE FROM department_requests
    WHERE participant_id = ? AND period = ? AND department_key = ?
  `).bind(participantId, period, departmentKeyFor(period, "未定")).run();
  return json({ ok: true });
}

async function listExternalParticipation(db: D1Database) {
  const rows = await db.prepare(`SELECT * FROM external_participation ORDER BY seiin_name, denokai_name, id`).all();
  return json(rows.results || []);
}

async function saveExternalParticipation(db: D1Database, body: Record<string, any>) {
  const id = Number(body.id || 0);
  const seiinName = asText(body.seiin_name, 100);
  const denokaiName = asText(body.denokai_name, 100);
  const seiin = externalSeiinGroups.find(group => group.name === seiinName);
  if (!seiinName || !denokaiName) return badRequest("聖院名と伝道会名を入力してください");
  if (!seiin || !seiin.denokai.includes(denokaiName)) return badRequest("聖院名と伝道会名の組み合わせが不正です");
  if (id) {
    const existing = await db.prepare(`SELECT id FROM external_participation WHERE id = ?`).bind(id).first();
    if (!existing) return badRequest("他聖院の参加入力が見つかりません");
  }
  const values = [
    seiinName,
    denokaiName,
    asNonNegativeInt(body.previous_participants),
    0,
    asNonNegativeInt(body.previous_lunch),
    asNonNegativeInt(body.previous_dinner),
    asNonNegativeInt(body.previous_shuttle),
    requiredEnum(body.previous_transport, ["none", "shuttle"], "none"),
    asText(body.previous_outbound_time_label, 20),
    asText(body.previous_return_time_label, 20),
    asNonNegativeInt(body.event_participants),
    asNonNegativeInt(body.event_breakfast),
    asNonNegativeInt(body.event_lunch_count),
    asNonNegativeInt(body.sendan_tea_count),
    asNonNegativeInt(body.event_shuttle),
    requiredEnum(body.event_transport, ["none", "shuttle"], "none"),
    asText(body.event_outbound_time_label, 20),
    asText(body.event_return_time_label, 20)
  ];
  if (id) {
    await db.prepare(`
      UPDATE external_participation
      SET seiin_name = ?, denokai_name = ?, previous_participants = ?, previous_breakfast = ?,
          previous_lunch = ?, previous_dinner = ?, previous_shuttle = ?, previous_transport = ?,
          previous_outbound_time_label = ?, previous_return_time_label = ?, event_participants = ?,
          event_breakfast = ?, event_lunch_count = ?, sendan_tea_count = ?, event_shuttle = ?,
          event_transport = ?, event_outbound_time_label = ?, event_return_time_label = ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).bind(...values, id).run();
    return json({ ok: true, id });
  }
  const saved = await db.prepare(`
    INSERT INTO external_participation (
      seiin_name, denokai_name, previous_participants, previous_breakfast, previous_lunch,
      previous_dinner, previous_shuttle, previous_transport, previous_outbound_time_label,
      previous_return_time_label, event_participants, event_breakfast, event_lunch_count,
      sendan_tea_count, event_shuttle, event_transport, event_outbound_time_label,
      event_return_time_label
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id
  `).bind(...values).first();
  return json({ ok: true, id: saved?.id });
}

async function deleteExternalParticipation(db: D1Database, id: number) {
  await db.prepare(`DELETE FROM external_participation WHERE id = ?`).bind(id).run();
  return json({ ok: true });
}

async function listExternalCounts(db: D1Database) {
  const rows = await db.prepare(`SELECT item_key, count FROM external_counts`).all();
  const texts = await db.prepare(`SELECT item_key, value AS count FROM external_texts`).all();
  return json([...(rows.results || []), ...(texts.results || [])]);
}

async function saveExternalCounts(db: D1Database, body: Record<string, any>) {
  for (const [key, value] of Object.entries(body.counts || {})) {
    if (!/^[a-z0-9_]+$/.test(key)) continue;
    await db.prepare(`
      INSERT INTO external_counts (item_key, count, updated_at)
      VALUES (?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(item_key) DO UPDATE SET count = excluded.count, updated_at = CURRENT_TIMESTAMP
    `).bind(key, asNonNegativeInt(value)).run();
  }
  for (const [key, value] of Object.entries(body.texts || {})) {
    if (!/^[a-z0-9_]+$/.test(key)) continue;
    await db.prepare(`
      INSERT INTO external_texts (item_key, value, updated_at)
      VALUES (?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(item_key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP
    `).bind(key, asText(value, 120)).run();
  }
  return json({ ok: true });
}

async function listAggregationEntries(db: D1Database) {
  const rows = await db.prepare(`
    SELECT denokai_id, item_key, value, updated_at
    FROM aggregation_entries
    ORDER BY denokai_id, item_key
  `).all();
  return json(rows.results || []);
}

async function saveAggregationEntries(db: D1Database, body: Record<string, any>) {
  const entries = Array.isArray(body.entries) ? body.entries : [];
  const normalized: { denokaiId: number; itemKey: string; value: number }[] = [];
  for (const entry of entries) {
    const denokaiId = Number(entry.denokai_id || 0);
    const itemKey = String(entry.item_key || "").trim();
    const value = asNonNegativeInt(entry.value);
    if (!await denokaiExists(db, denokaiId)) return badRequest("集計対象の伝道会が見つかりません");
    if (!aggregationItemKeys.has(itemKey)) return badRequest("集計項目が不正です");
    const current = await db.prepare(`
      SELECT value FROM aggregation_entries WHERE denokai_id = ? AND item_key = ?
    `).bind(denokaiId, itemKey).first();
    if (current && value < Number(current.value || 0)) return badRequest("前回より少ない数は保存できません");
    const totalKey = lockedAggregationTargetTotals[itemKey];
    if (totalKey) {
      const reported = Number((await db.prepare(`
        SELECT value FROM aggregation_entries WHERE denokai_id = ? AND item_key = ?
      `).bind(denokaiId, totalKey).first())?.value || 0);
      if (reported > 0 && current && Number(current.value || 0) !== value) return badRequest("ロック済みの目標は変更できません");
    }
    normalized.push({ denokaiId, itemKey, value });
  }
  for (const entry of normalized) {
    await db.prepare(`
      INSERT INTO aggregation_entries (denokai_id, item_key, value, updated_at)
      VALUES (?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(denokai_id, item_key) DO UPDATE SET
        value = excluded.value,
        updated_at = CURRENT_TIMESTAMP
    `).bind(entry.denokaiId, entry.itemKey, entry.value).run();
  }
  return json({ ok: true });
}

async function listDepartmentLeads(db: D1Database) {
  const rows = await db.prepare(`SELECT period, department_key, leader_name FROM department_leads`).all();
  return json(rows.results || []);
}

async function saveDepartmentLead(db: D1Database, body: Record<string, any>) {
  const period = String(body.period || "");
  const departmentKey = String(body.department_key || "");
  const leaderName = asText(body.leader_name, 120);
  const dept = departmentFor(departmentKey);
  if (!isPeriodKey(period) || !dept || dept.period !== period) return badRequest("部署が見つかりません");
  await db.prepare(`
    INSERT INTO department_leads (period, department_key, leader_name, updated_at)
    VALUES (?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(period, department_key) DO UPDATE SET leader_name = excluded.leader_name, updated_at = CURRENT_TIMESTAMP
  `).bind(period, departmentKey, leaderName).run();
  return json({ ok: true });
}

async function listNariAssignments(db: D1Database) {
  const assignments = await db.prepare(`
    SELECT period, altar, role, note, names AS legacy_names
    FROM nari_assignments
    ORDER BY period, altar, role
  `).all();
  const members = await db.prepare(`
    SELECT m.period, m.altar, m.role, m.participant_id
    FROM nari_assignment_members m
    INNER JOIN participants p ON p.id = m.participant_id
    ORDER BY period, altar, role, participant_id
  `).all();
  const memberIds = new Map<string, number[]>();
  for (const member of members.results || []) {
    const row = member as any;
    const key = `${row.period}:${row.altar}:${row.role}`;
    memberIds.set(key, [...(memberIds.get(key) || []), Number(row.participant_id)]);
  }
  return json((assignments.results || []).map((assignment: any) => ({
    ...assignment,
    participant_ids: memberIds.get(`${assignment.period}:${assignment.altar}:${assignment.role}`) || []
  })));
}

async function saveNariAssignment(db: D1Database, body: Record<string, any>) {
  const period = String(body.period || "");
  const altar = String(body.altar || "");
  const role = String(body.role || "");
  const note = asText(body.note, 500);
  const participantIds = Array.from(new Set(
    (Array.isArray(body.participant_ids) ? body.participant_ids : [])
      .map(value => Number(value))
      .filter(value => Number.isInteger(value) && value > 0)
  ));
  if (!["previous_day", "event_day"].includes(period) || !["木", "火", "土", "金", "水"].includes(altar) || !["斎主", "補佐", "霊査"].includes(role)) return badRequest("鳴り護摩の欄が見つかりません");
  const previousMembers = await db.prepare(`
    SELECT participant_id
    FROM nari_assignment_members
    WHERE period = ? AND altar = ? AND role = ?
  `).bind(period, altar, role).all();
  const previousIds = ((previousMembers.results || []) as any[]).map(row => Number(row.participant_id));
  for (const participantId of participantIds) {
    const participant = await db.prepare(`SELECT id FROM participants WHERE id = ?`).bind(participantId).first();
    if (!participant) return badRequest("参加者が見つかりません");
    const anotherAltar = await db.prepare(`
      SELECT altar FROM nari_assignment_members
      WHERE period = ? AND participant_id = ? AND altar != ?
      LIMIT 1
    `).bind(period, participantId, altar).first();
    if (anotherAltar) return badRequest("同じ期間に別の壇へ割り当て済みの参加者がいます");
  }
  await db.prepare(`
    INSERT INTO nari_assignments (period, altar, role, names, note, updated_at)
    VALUES (?, ?, ?, '', ?, CURRENT_TIMESTAMP)
    ON CONFLICT(period, altar, role) DO UPDATE SET note = excluded.note, updated_at = CURRENT_TIMESTAMP
  `).bind(period, altar, role, note).run();
  await db.prepare(`
    DELETE FROM nari_assignment_members
    WHERE period = ? AND altar = ? AND role = ?
  `).bind(period, altar, role).run();
  if (participantIds.length) {
    await db.batch(participantIds.map(participantId => db.prepare(`
      INSERT INTO nari_assignment_members (period, altar, role, participant_id)
      VALUES (?, ?, ?, ?)
    `).bind(period, altar, role, participantId)));
  }
  const removedIds = previousIds.filter(id => !participantIds.includes(id));
  if (removedIds.length) {
    await db.batch(removedIds.map(participantId => db.prepare(`
      UPDATE department_requests
      SET option1 = 'どれでも可', option2 = 'どれでも可'
      WHERE participant_id = ? AND period = ? AND department_key = ? AND option1 = ? AND instr(option2, ?) > 0
    `).bind(participantId, period, `${period}:鳴り護摩`, altar, role)));
  }
  return json({ ok: true });
}

async function listStaffAssignments(db: D1Database) {
  const rows = await db.prepare(`SELECT period, department_key, note, names AS legacy_names FROM staff_assignments`).all();
  const members = await db.prepare(`
    SELECT m.period, m.department_key, m.participant_id
    FROM staff_assignment_members m
    INNER JOIN participants p ON p.id = m.participant_id
  `).all();
  const memberIds = new Map<string, number[]>();
  for (const member of members.results || []) {
    const row = member as any;
    const key = `${row.period}:${row.department_key}`;
    memberIds.set(key, [...(memberIds.get(key) || []), Number(row.participant_id)]);
  }
  return json((rows.results || []).map((row: any) => ({ ...row, participant_ids: memberIds.get(`${row.period}:${row.department_key}`) || [] })));
}

async function saveStaffAssignment(db: D1Database, body: Record<string, any>) {
  const period = String(body.period || "");
  const departmentKey = String(body.department_key || "");
  const note = asText(body.note, 500);
  const participantIds = Array.from(new Set((Array.isArray(body.participant_ids) ? body.participant_ids : []).map(Number).filter(id => Number.isInteger(id) && id > 0)));
  const dept = departmentFor(departmentKey);
  if (!isPeriodKey(period) || !dept || dept.period !== period) return badRequest("部署が見つかりません");
  for (const participantId of participantIds) {
    if (!await db.prepare(`SELECT id FROM participants WHERE id = ?`).bind(participantId).first()) return badRequest("参加者が見つかりません");
  }
  await db.prepare(`
    INSERT INTO staff_assignments (period, department_key, names, note, updated_at)
    VALUES (?, ?, '', ?, CURRENT_TIMESTAMP)
    ON CONFLICT(period, department_key) DO UPDATE SET note = excluded.note, updated_at = CURRENT_TIMESTAMP
  `).bind(period, departmentKey, note).run();
  await db.prepare(`DELETE FROM staff_assignment_members WHERE period = ? AND department_key = ?`).bind(period, departmentKey).run();
  if (participantIds.length) await db.batch(participantIds.map(id => db.prepare(`INSERT INTO staff_assignment_members (period, department_key, participant_id) VALUES (?, ?, ?)`).bind(period, departmentKey, id)));
  return json({ ok: true });
}

async function ensureRitualAssignmentsTable(db: D1Database) {
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS ritual_assignments (
      period TEXT NOT NULL CHECK (period IN ('previous_day', 'event_day')),
      role_key TEXT NOT NULL,
      names TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (period, role_key)
    )
  `).run();
}

async function listRitualAssignments(db: D1Database) {
  await ensureRitualAssignmentsTable(db);
  const rows = await db.prepare(`
    SELECT period, role_key, names
    FROM ritual_assignments
    ORDER BY period, role_key
  `).all();
  return json(rows.results || []);
}

async function saveRitualAssignment(db: D1Database, body: Record<string, any>) {
  await ensureRitualAssignmentsTable(db);
  const period = String(body.period || "");
  const roleKey = asText(body.role_key, 120);
  const names = asText(body.names, 1000);
  if (!["previous_day", "event_day"].includes(period) || !roleKey) return badRequest("儀式スタッフ表の欄が見つかりません");
  await db.prepare(`
    INSERT INTO ritual_assignments (period, role_key, names, updated_at)
    VALUES (?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(period, role_key) DO UPDATE SET names = excluded.names, updated_at = CURRENT_TIMESTAMP
  `).bind(period, roleKey, names).run();
  return json({ ok: true });
}

async function ensureMeetingMaterialsTables(db: D1Database) {
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS meetings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      meeting_date TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL DEFAULT '',
      decisions TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).run();
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS meeting_topics (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      meeting_id INTEGER NOT NULL DEFAULT 1,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).run();
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS meeting_topic_answers (
      meeting_id INTEGER NOT NULL DEFAULT 1,
      topic_id INTEGER NOT NULL,
      denokai_id INTEGER NOT NULL,
      answer TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (meeting_id, topic_id, denokai_id),
      FOREIGN KEY (meeting_id) REFERENCES meetings(id) ON DELETE CASCADE,
      FOREIGN KEY (topic_id) REFERENCES meeting_topics(id) ON DELETE CASCADE,
      FOREIGN KEY (denokai_id) REFERENCES denokai(id) ON DELETE CASCADE
    )
  `).run();
  await db.prepare(`
    INSERT INTO meetings (id, meeting_date, title, sort_order)
    SELECT 1, '2026/12/06', '第1回会議', 1
    WHERE NOT EXISTS (SELECT 1 FROM meetings)
  `).run();
  await db.prepare(`
    INSERT INTO meeting_topics (meeting_id, title, description, sort_order)
    SELECT 1, 'テーマ', '第32回の全体テーマ案', 1
    WHERE NOT EXISTS (SELECT 1 FROM meeting_topics WHERE meeting_id = 1)
  `).run();
  await db.prepare(`
    INSERT INTO meeting_topics (meeting_id, title, description, sort_order)
    SELECT 1, 'キャッチフレーズ', 'ポスターや案内に使う短い言葉', 2
    WHERE NOT EXISTS (SELECT 1 FROM meeting_topics WHERE meeting_id = 1 AND title = 'キャッチフレーズ')
  `).run();
}

async function listMeetingMaterials(db: D1Database, meetingIdParam = 0) {
  await ensureMeetingMaterialsTables(db);
  const requestedMeetingId = Number(meetingIdParam || 0);
  const fallbackMeetingId = Number((await db.prepare(`
    SELECT id FROM meetings WHERE active = 1 ORDER BY sort_order, id LIMIT 1
  `).first())?.id || 1);
  const meetingId = requestedMeetingId && await db.prepare(`SELECT id FROM meetings WHERE id = ? AND active = 1`).bind(requestedMeetingId).first()
    ? requestedMeetingId
    : fallbackMeetingId;
  const meetings = await db.prepare(`
    SELECT id, meeting_date, title, decisions, sort_order, active
    FROM meetings
    WHERE active = 1
    ORDER BY sort_order, id
  `).all();
  const topics = await db.prepare(`
    SELECT id, meeting_id, title, description, sort_order, active
    FROM meeting_topics
    WHERE active = 1 AND meeting_id = ?
    ORDER BY sort_order, id
  `).bind(meetingId).all();
  const answers = await db.prepare(`
    SELECT meeting_id, topic_id, denokai_id, answer
    FROM meeting_topic_answers
    WHERE meeting_id = ?
    ORDER BY topic_id, denokai_id
  `).bind(meetingId).all();
  return json({ meetings: meetings.results || [], active_meeting_id: meetingId, topics: topics.results || [], answers: answers.results || [] });
}

async function saveMeeting(db: D1Database, body: Record<string, any>) {
  await ensureMeetingMaterialsTables(db);
  const id = Number(body.id || 0);
  const meetingDate = asText(body.meeting_date, 20);
  const title = asText(body.title, 100) || "会議";
  const decisions = asText(body.decisions, 3000);
  if (id) {
    const current = await db.prepare(`SELECT id FROM meetings WHERE id = ?`).bind(id).first();
    if (!current) return badRequest("会議が見つかりません");
    await db.prepare(`
      UPDATE meetings
      SET meeting_date = ?, title = ?, decisions = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).bind(meetingDate, title, decisions, id).run();
    return json({ ok: true, id });
  }
  const nextOrder = Number((await db.prepare(`SELECT COALESCE(MAX(sort_order), 0) + 1 AS next_order FROM meetings`).first())?.next_order || 1);
  const saved = await db.prepare(`
    INSERT INTO meetings (meeting_date, title, decisions, sort_order)
    VALUES (?, ?, ?, ?)
    RETURNING id
  `).bind(meetingDate, title, decisions, nextOrder).first();
  const meetingId = Number(saved?.id || 0);
  return json({ ok: true, id: meetingId });
}

async function saveMeetingTopic(db: D1Database, body: Record<string, any>) {
  await ensureMeetingMaterialsTables(db);
  const id = Number(body.id || 0);
  const meetingId = Number(body.meeting_id || 1);
  const title = asText(body.title, 100);
  const description = asText(body.description, 300);
  const sortOrder = asNonNegativeInt(body.sort_order);
  if (!title) return badRequest("議題を入力してください");
  if (!await db.prepare(`SELECT id FROM meetings WHERE id = ? AND active = 1`).bind(meetingId).first()) return badRequest("会議が見つかりません");
  if (id) {
    const current = await db.prepare(`SELECT id FROM meeting_topics WHERE id = ?`).bind(id).first();
    if (!current) return badRequest("議題が見つかりません");
    await db.prepare(`
      UPDATE meeting_topics
      SET title = ?, description = ?, sort_order = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).bind(title, description, sortOrder, id).run();
    return json({ ok: true, id });
  }
  const nextOrder = sortOrder || Number((await db.prepare(`SELECT COALESCE(MAX(sort_order), 0) + 1 AS next_order FROM meeting_topics WHERE meeting_id = ?`).bind(meetingId).first())?.next_order || 1);
  const saved = await db.prepare(`
    INSERT INTO meeting_topics (meeting_id, title, description, sort_order)
    VALUES (?, ?, ?, ?)
    RETURNING id
  `).bind(meetingId, title, description, nextOrder).first();
  return json({ ok: true, id: saved?.id });
}

async function deleteMeetingTopic(db: D1Database, id: number) {
  await ensureMeetingMaterialsTables(db);
  await db.prepare(`
    UPDATE meeting_topics
    SET active = 0, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).bind(id).run();
  return json({ ok: true });
}

async function saveMeetingAnswer(db: D1Database, body: Record<string, any>) {
  await ensureMeetingMaterialsTables(db);
  const meetingId = Number(body.meeting_id || 1);
  const topicId = Number(body.topic_id || 0);
  const denokaiId = Number(body.denokai_id || 0);
  const answer = asText(body.answer, 1200);
  if (!meetingId || !topicId || !denokaiId) return badRequest("回答欄が見つかりません");
  if (!await db.prepare(`SELECT id FROM meeting_topics WHERE id = ? AND meeting_id = ? AND active = 1`).bind(topicId, meetingId).first()) return badRequest("議題が見つかりません");
  if (!await denokaiExists(db, denokaiId)) return badRequest("伝道会が見つかりません");
  await db.prepare(`
    INSERT INTO meeting_topic_answers (meeting_id, topic_id, denokai_id, answer, updated_at)
    VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(meeting_id, topic_id, denokai_id) DO UPDATE SET answer = excluded.answer, updated_at = CURRENT_TIMESTAMP
  `).bind(meetingId, topicId, denokaiId, answer).run();
  return json({ ok: true });
}

async function ensureMiscTasksTable(db: D1Database) {
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS general_affairs_tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL DEFAULT '総務',
      title TEXT NOT NULL DEFAULT '',
      timing TEXT NOT NULL DEFAULT '',
      handler TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT '未着手',
      memo TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).run();
  const defaults = [
    ["会議", "議題を決める", "", 1],
    ["会議", "各部署より議題を募る", "", 2],
    ["会議", "会議進行", "必要時", 3],
    ["会議", "議事録作成", "", 4],
    ["会議", "LINEミーティング進行、議事録", "", 5],
    ["通達", "弥勒寺通達作成：前回と相違部分", "3月頭", 6],
    ["通達", "八大明王札・明王招財玉の通達作成、中央承認、全聖院FAX", "3月末", 7],
    ["指揮系統", "収天終了後の挨拶の指揮系統", "", 8],
    ["指揮系統", "春季大典（点伝会後）挨拶の指揮系統", "", 9],
    ["広報", "チラシ作成、天通新聞承認、割振り", "", 10],
    ["スケジュール", "各部署スケジュール確認、作成", "", 11],
    ["スケジュール", "前日、当日タイムテーブル作成", "", 12],
    ["会場", "会場レイアウト作成", "", 13],
    ["その他", "その他", "", 14]
  ];
  for (const row of defaults) {
    await db.prepare(`
      INSERT INTO general_affairs_tasks (category, title, timing, sort_order)
      SELECT ?, ?, ?, ?
      WHERE NOT EXISTS (SELECT 1 FROM general_affairs_tasks WHERE title = ?)
    `).bind(row[0], row[1], row[2], row[3], row[1]).run();
  }
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS general_affairs_schedules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      department TEXT NOT NULL DEFAULT '',
      timing TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL DEFAULT '',
      handler TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT '未着手',
      memo TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).run();
  const scheduleDefaults = [
    ["総務", "3月", "弥勒寺通達の原稿作成期日 3/20", 1],
    ["総務", "4月", "八大明王札、明王招財玉の案内作成、中央承認", 2],
    ["チラシ作成", "3月", "チラシ天通新聞社依頼", 3],
    ["チラシ", "3月", "チラシ数確定、伝道会振分け", 4],
    ["集計", "2月〜4月", "護摩木達成状況の中間確認、4月中旬提出", 5],
    ["会計", "2月〜5月", "予算計画書、仮払い、精算", 6],
    ["儀式", "3月〜5月", "儀式スタッフ募集、練成会、予行練習", 7],
    ["接待", "4月〜前日", "理事・弥勒寺御一行名簿確認、前日より接待", 8],
    ["弁当注文", "4月〜5月", "業者決定、注文数確定後注文", 9],
    ["道具販売", "2月〜5月", "道具注文、陳列道具決定、数量準備", 10],
    ["設営", "4月", "会場レイアウト、机・イスのカウント", 11],
    ["送迎", "3月〜5月", "送迎窓口、車の確保、駅・駐車場・ホテル送迎確認", 12],
    ["渉外", "4月〜5月", "消防・警察届け、近隣地域あいさつ", 13],
    ["レンタル", "4月〜前日", "机、イス、テント等の必要数報告、搬入確認", 14]
  ];
  for (const row of scheduleDefaults) {
    await db.prepare(`
      INSERT INTO general_affairs_schedules (department, timing, content, sort_order)
      SELECT ?, ?, ?, ?
      WHERE NOT EXISTS (SELECT 1 FROM general_affairs_schedules WHERE department = ? AND content = ?)
    `).bind(row[0], row[1], row[2], row[3], row[0], row[2]).run();
  }
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS general_affairs_timetable (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      day_label TEXT NOT NULL DEFAULT '',
      time_label TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL DEFAULT '',
      memo TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).run();
  const timetableDefaults = [
    ["前日", "7:30", "集合、荷下ろし", "会場駐車、朝食各自用意", 1],
    ["前日", "8:10", "朝礼、作業開始", "代表三役・実行委員会、テント立ち上げ等", 2],
    ["前日", "10:15", "儀式全体リハ", "明王、三神含む", 3],
    ["前日", "12:00", "昼食", "弁当", 4],
    ["前日", "14:30", "五行鳴り護摩開始", "", 5],
    ["前日", "15:00", "天地免劫修法", "前夜祭儀式", 6],
    ["前日", "16:00", "前夜祭イベント", "神仙会", 7],
    ["当日", "6:30", "受付開始", "テント立ち上げ作業", 8],
    ["当日", "7:00", "朝食", "おにぎり予約制", 9],
    ["当日", "7:30", "朝礼", "代表三役・実行委員会", 10],
    ["当日", "8:00", "全体リハーサル", "8:00〜10:00", 11],
    ["当日", "9:30", "道具販売、国父様代行到着予定", "作業を止め全員でお迎え", 12],
    ["当日", "11:00", "護摩儀式開始", "主弁入壇、儀式開始宣言", 13],
    ["当日", "13:00", "直会、儀式終了", "昼食 13:00〜13:45", 14],
    ["当日", "13:30", "得道儀式", "神仙会・得道儀式", 15],
    ["当日", "14:30", "後片付け開始", "", 16],
    ["当日", "16:00", "打ち上げ、終礼、解散", "", 17]
  ];
  for (const row of timetableDefaults) {
    await db.prepare(`
      INSERT INTO general_affairs_timetable (day_label, time_label, content, memo, sort_order)
      SELECT ?, ?, ?, ?, ?
      WHERE NOT EXISTS (SELECT 1 FROM general_affairs_timetable WHERE day_label = ? AND time_label = ? AND content = ?)
    `).bind(row[0], row[1], row[2], row[3], row[4], row[0], row[1], row[2]).run();
  }
}

async function listMiscTasks(db: D1Database) {
  await ensureMiscTasksTable(db);
  const rows = await db.prepare(`
    SELECT id, category, title, timing, handler, status, memo, sort_order
    FROM general_affairs_tasks
    WHERE active = 1
    ORDER BY sort_order, id
  `).all();
  return json(rows.results || []);
}

async function saveMiscTask(db: D1Database, body: Record<string, any>) {
  await ensureMiscTasksTable(db);
  const id = Number(body.id || 0);
  const category = asText(body.category, 80) || "総務";
  const title = asText(body.title, 200);
  const timing = asText(body.timing, 80);
  const handler = asText(body.handler, 120);
  const status = requiredEnum(body.status, ["未着手", "進行中", "確認待ち", "完了"], "未着手");
  const memo = asText(body.memo, 1000);
  const sortOrder = asNonNegativeInt(body.sort_order);
  if (!title && id) return badRequest("業務内容を入力してください");
  if (id) {
    await db.prepare(`
      UPDATE general_affairs_tasks
      SET category = ?, title = ?, timing = ?, handler = ?, status = ?, memo = ?, sort_order = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).bind(category, title, timing, handler, status, memo, sortOrder, id).run();
    return json({ ok: true, id });
  }
  const nextOrder = sortOrder || Number((await db.prepare(`SELECT COALESCE(MAX(sort_order), 0) + 1 AS next_order FROM general_affairs_tasks`).first())?.next_order || 1);
  const saved = await db.prepare(`
    INSERT INTO general_affairs_tasks (category, title, timing, handler, status, memo, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    RETURNING id
  `).bind(category, title || "追加業務", timing, handler, status, memo, nextOrder).first();
  return json({ ok: true, id: saved?.id });
}

async function deleteMiscTask(db: D1Database, id: number) {
  await ensureMiscTasksTable(db);
  await db.prepare(`
    UPDATE general_affairs_tasks
    SET active = 0, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).bind(id).run();
  return json({ ok: true });
}

async function listGeneralAffairsSchedules(db: D1Database) {
  await ensureMiscTasksTable(db);
  const rows = await db.prepare(`
    SELECT id, department, timing, content, handler, status, memo, sort_order
    FROM general_affairs_schedules
    WHERE active = 1
    ORDER BY sort_order, id
  `).all();
  return json(rows.results || []);
}

async function saveGeneralAffairsSchedule(db: D1Database, body: Record<string, any>) {
  await ensureMiscTasksTable(db);
  const id = Number(body.id || 0);
  const department = asText(body.department, 100);
  const timing = asText(body.timing, 80);
  const content = asText(body.content, 500);
  const handler = asText(body.handler, 120);
  const status = requiredEnum(body.status, ["未着手", "進行中", "確認待ち", "完了"], "未着手");
  const memo = asText(body.memo, 1000);
  const sortOrder = asNonNegativeInt(body.sort_order);
  if (id) {
    await db.prepare(`
      UPDATE general_affairs_schedules
      SET department = ?, timing = ?, content = ?, handler = ?, status = ?, memo = ?, sort_order = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).bind(department, timing, content, handler, status, memo, sortOrder, id).run();
    return json({ ok: true, id });
  }
  const nextOrder = sortOrder || Number((await db.prepare(`SELECT COALESCE(MAX(sort_order), 0) + 1 AS next_order FROM general_affairs_schedules`).first())?.next_order || 1);
  const saved = await db.prepare(`
    INSERT INTO general_affairs_schedules (department, timing, content, handler, status, memo, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    RETURNING id
  `).bind(department || "追加部署", timing, content || "追加予定", handler, status, memo, nextOrder).first();
  return json({ ok: true, id: saved?.id });
}

async function listGeneralAffairsTimetable(db: D1Database) {
  await ensureMiscTasksTable(db);
  const rows = await db.prepare(`
    SELECT id, day_label, time_label, content, memo, sort_order
    FROM general_affairs_timetable
    WHERE active = 1
    ORDER BY sort_order, id
  `).all();
  return json(rows.results || []);
}

async function saveGeneralAffairsTimetable(db: D1Database, body: Record<string, any>) {
  await ensureMiscTasksTable(db);
  const id = Number(body.id || 0);
  const dayLabel = requiredEnum(body.day_label, ["前日", "当日"], "前日");
  const timeLabel = asText(body.time_label, 40);
  const content = asText(body.content, 500);
  const memo = asText(body.memo, 1000);
  const sortOrder = asNonNegativeInt(body.sort_order);
  if (id) {
    await db.prepare(`
      UPDATE general_affairs_timetable
      SET day_label = ?, time_label = ?, content = ?, memo = ?, sort_order = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).bind(dayLabel, timeLabel, content, memo, sortOrder, id).run();
    return json({ ok: true, id });
  }
  const nextOrder = sortOrder || Number((await db.prepare(`SELECT COALESCE(MAX(sort_order), 0) + 1 AS next_order FROM general_affairs_timetable`).first())?.next_order || 1);
  const saved = await db.prepare(`
    INSERT INTO general_affairs_timetable (day_label, time_label, content, memo, sort_order)
    VALUES (?, ?, ?, ?, ?)
    RETURNING id
  `).bind(dayLabel, timeLabel, content || "追加予定", memo, nextOrder).first();
  return json({ ok: true, id: saved?.id });
}

async function listArrangements(db: D1Database) {
  const arrangements = await db.prepare(`
    SELECT * FROM arrangements ORDER BY sort_order, id
  `).all();
  const details = await db.prepare(`
    SELECT * FROM arrangement_details ORDER BY arrangement_id, sort_order, id
  `).all();
  return json({
    arrangements: arrangements.results || [],
    details: details.results || []
  });
}

async function saveArrangement(db: D1Database, body: Record<string, any>) {
  const id = Number(body.id || 0);
  if (!id) {
    const maxOrder = Number((await db.prepare(`
      SELECT COALESCE(MAX(sort_order), 0) AS sort_order FROM arrangements
    `).first())?.sort_order || 0);
    const saved = await db.prepare(`
      INSERT INTO arrangements (category, kind, destination, handler, arranged_on, due_on, received_on, status, memo, sort_order, updated_at)
      VALUES (?, '注文', '', '', '', '', '', '未手配', '', ?, CURRENT_TIMESTAMP) RETURNING id
    `).bind(asText(body.category, 60), maxOrder + 1).first();
    return json({ ok: true, id: saved?.id });
  }
  const current = await db.prepare(`SELECT category, kind, status, memo FROM arrangements WHERE id = ?`).bind(id).first() as any;
  if (!current) return badRequest("手配項目が見つかりません");
  await db.prepare(`
    UPDATE arrangements
    SET category = ?, kind = ?, destination = ?, handler = ?, arranged_on = ?, due_on = ?, received_on = ?,
        status = ?, memo = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).bind(
    asText(body.category ?? current?.category ?? "", 60),
    requiredEnum(body.kind ?? current?.kind, ["注文", "届け出"], "注文"),
    asText(body.destination, 120),
    asText(body.handler, 120),
    asText(body.arranged_on, 20),
    asText(body.due_on, 20),
    asText(body.received_on, 20),
    asText(body.status ?? current?.status ?? "未手配", 40),
    asText(body.memo ?? current?.memo ?? "", 1000),
    id
  ).run();
  return json({ ok: true, id });
}

async function saveArrangementDetail(db: D1Database, body: Record<string, any>) {
  const id = Number(body.id || 0);
  const arrangementId = Number(body.arrangement_id || 0);
  const name = asText(body.name, 120);
  if (id) {
    const current = await db.prepare(`SELECT unit, memo FROM arrangement_details WHERE id = ?`).bind(id).first() as any;
    if (!current) return badRequest("手配明細が見つかりません");
    await db.prepare(`
      UPDATE arrangement_details
      SET name = ?, quantity = ?, quantity_500ml = ?, quantity_izumi = ?, unit = ?, handler = ?, memo = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).bind(
      name,
      asNonNegativeInt(body.quantity),
      asNonNegativeInt(body.quantity_500ml),
      asNonNegativeInt(body.quantity_izumi),
      asText(body.unit ?? current?.unit ?? "", 20),
      asText(body.handler, 120),
      asText(body.memo ?? current?.memo ?? "", 1000),
      id
    ).run();
    return json({ ok: true, id });
  }
  if (!arrangementId) return badRequest("明細の追加先が見つかりません");
  const arrangement = await db.prepare(`SELECT category FROM arrangements WHERE id = ?`).bind(arrangementId).first() as any;
  if (!arrangement) return badRequest("明細の追加先が見つかりません");
  let nextOrder = Number((await db.prepare(`
    SELECT COALESCE(MAX(sort_order), 0) AS sort_order FROM arrangement_details WHERE arrangement_id = ?
  `).bind(arrangementId).first())?.sort_order || 0) + 1;
  if (arrangement?.category === "御神水") {
    const spareOrder = Number((await db.prepare(`
      SELECT sort_order FROM arrangement_details WHERE arrangement_id = ? AND name = '予備'
    `).bind(arrangementId).first())?.sort_order || nextOrder);
    await db.prepare(`
      UPDATE arrangement_details
      SET sort_order = sort_order + 1
      WHERE arrangement_id = ? AND sort_order >= ?
    `).bind(arrangementId, spareOrder).run();
    nextOrder = spareOrder;
  }
  const saved = await db.prepare(`
    INSERT INTO arrangement_details (arrangement_id, name, quantity, quantity_500ml, quantity_izumi, unit, handler, memo, sort_order, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP) RETURNING id
  `).bind(
    arrangementId,
    name || (arrangement?.category === "御神水" ? "" : "追加明細"),
    asNonNegativeInt(body.quantity),
    asNonNegativeInt(body.quantity_500ml),
    asNonNegativeInt(body.quantity_izumi),
    asText(body.unit, 20),
    asText(body.handler, 120),
    asText(body.memo, 1000),
    nextOrder
  ).first();
  return json({ ok: true, id: saved?.id });
}

async function syncNariAssignmentsToRequests(db: D1Database, period: string) {
  const assignments = await db.prepare(`
    SELECT m.participant_id, m.altar, m.role
    FROM nari_assignment_members m
    WHERE m.period = ?
    ORDER BY m.participant_id, m.altar, m.role
  `).bind(period).all();
  const requests = await db.prepare(`
    SELECT id, participant_id
    FROM department_requests
    WHERE period = ? AND department_key = ?
  `).bind(period, `${period}:鳴り護摩`).all();

  const assigned = new Map<number, { altar: string; roles: Set<string> }>();
  const assignmentRows = (assignments.results || []) as any[];
  const requestRows = (requests.results || []) as any[];
  for (const row of assignmentRows) {
    const participantId = Number(row.participant_id);
    const current = assigned.get(participantId) || { altar: String(row.altar), roles: new Set<string>() };
    if (current.altar === row.altar) current.roles.add(String(row.role));
    assigned.set(participantId, current);
  }

  const roleOrder = ["斎主", "補佐", "霊査"];
  for (const req of requestRows) {
    const next = assigned.get(req.participant_id);
    if (!next || !next.roles.size) continue;
    const roleText = roleOrder.filter(role => next.roles.has(role)).join(" / ");
    await db.prepare(`
      UPDATE department_requests
      SET option1 = ?, option2 = ?
      WHERE id = ?
    `).bind(next.altar, roleText, req.id).run();
  }
}

async function getMaster(db: D1Database) {
  const denokai = await db.prepare(`SELECT id, name FROM denokai ORDER BY sort_order`).all();
  const roles = await db.prepare(`SELECT role_name, person_name FROM event_roles ORDER BY sort_order`).all();
  return {
    event: { name: EVENT_NAME, previousDay: PREVIOUS_DAY, eventDay: EVENT_DAY },
    periods,
    groups,
    departments,
    externalSeiinGroups,
    denokai: denokai.results || [],
    roles: roles.results || []
  };
}

function appHtml() {
  return html`<!doctype html>
<html lang="ja">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${EVENT_NAME}</title>
  <style>
    :root { color-scheme: light; --bg:#f8f1fb; --panel:#fffafd; --line:#e9d8ef; --ink:#312837; --muted:#75687c; --purple:#8b55b5; --pink:#f7ddeb; --blue:#e3f3fb; --mint:#dff4e9; --external-bg:#eef5ff; --external-head:#dceaff; --external-line:#8fb4e8; --external-ink:#294b7a; }
    * { box-sizing: border-box; }
    body { margin:0; font-family: system-ui, -apple-system, "Hiragino Sans", "Yu Gothic", sans-serif; color:var(--ink); background:var(--bg); }
    header { position:sticky; top:0; z-index:2; padding:14px 18px; background:#f1e2f7; border-bottom:1px solid var(--line); }
    h1 { margin:0; font-size:20px; }
    main { max-width:1180px; margin:0 auto; padding:14px; display:grid; gap:12px; }
    body.full-width main { max-width:none; width:100%; padding:14px 18px; }
    body.arrangement-wide main { max-width:none; width:100%; padding:14px 0; }
    body.full-width section.wide { border-left:0; border-right:0; border-radius:0; }
    body.arrangement-wide #arrangementPage { border-left:0; border-right:0; border-radius:0; }
    section { background:var(--panel); border:1px solid var(--line); border-radius:8px; padding:12px; }
    h2 { margin:0 0 10px; font-size:17px; }
    h3 { margin:14px 0 8px; font-size:15px; color:#57336b; }
    label { font-weight:700; font-size:13px; }
    input, select { width:100%; min-height:40px; border:1px solid #d8c7df; border-radius:7px; padding:8px 10px; background:white; font-size:15px; }
    button { border:0; border-radius:7px; padding:10px 14px; background:var(--purple); color:white; font-weight:700; cursor:pointer; }
    button.secondary { background:#efe3f4; color:#4b315d; }
    button.danger { background:#b34b5d; }
    button:disabled { opacity:.62; cursor:progress; }
    .confirm-backdrop { position:fixed; inset:0; z-index:20; display:grid; place-items:center; padding:18px; background:rgba(49,40,55,.28); }
    .confirm-box { width:min(360px, 100%); border:1px solid var(--line); border-radius:8px; background:white; padding:14px; box-shadow:0 12px 28px rgba(49,40,55,.18); }
    .confirm-message { margin:0 0 14px; font-weight:700; }
    .confirm-actions { display:flex; justify-content:flex-end; gap:8px; }
    .grid { display:grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap:10px; }
    .row { display:flex; flex-wrap:wrap; gap:8px; align-items:center; }
    .participation-toggle { display:inline-flex; align-items:center; gap:10px; padding:8px 10px; border:1px solid #dcc5e8; border-radius:7px; background:white; }
    .participation-toggle input { width:22px; min-height:22px; }
    .participation-title { display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; }
    .period { border-left:6px solid #d5b3e7; }
    .period.event_day { border-left-color:#f0aac9; }
    .period.preparation { border-left-color:#a8d9ee; }
    .period.after { border-left-color:#a9dfc3; }
    .disabled { opacity:.45; pointer-events:none; filter:grayscale(.2); }
    .checkgrid { display:grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap:7px; }
    .check { min-height:38px; display:flex; align-items:center; gap:7px; padding:7px 9px; border:1px solid #e1d1e8; border-radius:7px; background:white; font-weight:600; }
    .check input { width:20px; min-height:20px; }
    .dept-label-text { min-width:0; line-height:1.25; }
    .dept-label-main { display:block; white-space:nowrap; }
    .dept-label-note { display:block; font-size:12px; }
    .other-check { grid-column: span 2; }
    .other-note { flex:1; min-width:120px; min-height:30px; padding:4px 6px; }
    .dept-option-block { display:grid; gap:7px; align-content:start; }
    .subopts { padding:8px; border:1px dashed #d7bddf; border-radius:7px; background:#fff; }
    .subopts .row label { font-weight:600; }
    .subopts input { width:auto; min-height:auto; }
    .cards { display:grid; gap:8px; }
    .card { border:1px solid var(--line); border-radius:8px; background:white; padding:10px; }
    .muted { color:var(--muted); font-size:13px; }
    .top-tabs, .tabs { display:flex; gap:8px; flex-wrap:wrap; }
    .tab { background:#eee0f5; color:#4d3260; }
    .recruitment-badge { display:inline-flex; align-items:center; justify-content:center; min-width:22px; height:22px; padding:0 5px; margin-left:6px; border-radius:11px; background:#b32943; color:white; font-size:12px; line-height:1; }
    .recruitment-badge[hidden] { display:none; }
    .tab.active { background:var(--purple); color:white; }
    .tab.external-tab { background:#e7eefc; color:var(--external-ink); }
    .tab.external-tab.active { background:#6e8fd2; color:white; }
    .page { display:none; }
    .page.active { display:block; }
    .external-page { border-color:var(--external-line); background:linear-gradient(180deg, #f7faff 0%, var(--panel) 38%); }
    .external-page h2, .external-page h3 { color:var(--external-ink); }
    .external-page input, .external-page select { border-color:#b9cdef; min-height:48px; font-size:18px; font-weight:600; padding:10px 14px; }
    .external-page input[type="number"] { text-align:right; }
    .external-page label { font-size:15px; font-weight:700; }
    .external-page .table-wrap { border-color:var(--external-line); }
    .external-page th { background:var(--external-head); color:var(--external-ink); }
    .input-layout { display:grid; gap:14px; align-items:start; }
    .participant-basic-grid { display:grid; grid-template-columns:minmax(180px, 1fr) minmax(220px, 1fr) 150px; gap:10px; align-items:end; }
    .committee-toggle { height:40px; min-height:40px; display:flex; align-items:center; justify-content:center; gap:10px; border:1px solid #d8c7df; border-radius:7px; background:white; font-weight:700; font-size:15px; padding:4px 10px; }
    .committee-toggle input { width:22px; height:22px; min-height:0; }
    .table-wrap { overflow:auto; border:1px solid var(--line); border-radius:4px; background:white; }
    table { width:100%; border-collapse:collapse; table-layout:fixed; min-width:720px; }
    th, td { border:1px solid #d8c5e2; padding:7px 9px; text-align:left; vertical-align:middle; font-size:14px; line-height:1.35; font-weight:500; overflow-wrap:anywhere; }
    th { background:#eadcf1; color:#3f2d4a; font-weight:700; font-size:15px; }
    tr:nth-child(even) td { background:#fffafd; }
    .checkcol { width:68px; text-align:center; }
    .narrow { width:58px; }
    .timecol { width:76px; white-space:nowrap; }
    .namecol { width:auto; }
    .medium { width:118px; }
    .widecol { width:180px; }
    .moneycol { text-align:right; white-space:nowrap; vertical-align:middle; }
    .table-wrap th:first-child, .table-wrap td:first-child { text-align:left; vertical-align:middle; }
    .summary-count-table th { text-align:center; vertical-align:middle; }
    .summary-count-table td:not(:first-child),
    .summary-count-table tbody th:not(:first-child) { text-align:right; vertical-align:middle; }
    .bento-table th:nth-child(3), .bento-table td:nth-child(3),
    .tea-table th:nth-child(3), .tea-table td:nth-child(3),
    .bento-table th:nth-child(4), .bento-table td:nth-child(4),
    .tea-table th:nth-child(4), .tea-table td:nth-child(4) { text-align:right; vertical-align:middle; white-space:nowrap; overflow-wrap:normal; }
    .table-wrap + h3, h3 + .table-wrap { margin-top:8px; }
    td.actions { white-space:nowrap; }
    td.actions button { padding:6px 8px; }
    .side-table table { min-width:0; }
    .side-table th, .side-table td { font-size:12px; padding:6px; }
    .side-table .actions { width:116px; }
    .print-actions { display:flex; gap:8px; flex-wrap:wrap; margin-bottom:10px; }
    .pdf-button { margin-bottom:0; }
    .pdf-rendering header, .pdf-rendering .top-tabs, .pdf-rendering .tabs, .pdf-rendering button, .pdf-rendering .print-actions, .pdf-rendering .pdf-button { display:none !important; }
    .pdf-rendering main { display:block; padding:0; max-width:none; }
    .pdf-rendering section.page { display:none !important; border:0; padding:0; }
    .pdf-rendering section.page.active { display:block !important; background:white; }
    .pdf-rendering .table-wrap { overflow:visible; border:0; }
    .pdf-rendering #aggregationPage { width:283mm; }
    .pdf-rendering #aggregationPage h2 { display:none !important; }
    .pdf-rendering #aggregationPage .aggregation-print-title { display:grid; grid-template-columns:1fr auto 1fr; align-items:end; margin:0 0 3mm; color:#111; font-weight:700; }
    .pdf-rendering #aggregationPage .aggregation-print-title-main { grid-column:2; text-align:center; font-size:14px; letter-spacing:0; }
    .pdf-rendering #aggregationPage .aggregation-print-date { grid-column:3; justify-self:end; font-size:8px; font-weight:500; }
    .pdf-rendering #aggregationPage .aggregation-toolbar,
    .pdf-rendering #aggregationPage .temple-summary { display:none !important; }
    .pdf-rendering #aggregationPage .aggregation-subtabs { display:none !important; }
    .pdf-rendering #aggregationPage .aggregation-panel:not(.active) { display:none !important; }
    .pdf-rendering #aggregationPage .aggregation-table { width:100%; min-width:0; table-layout:fixed; border:1.4px solid #111; }
    .pdf-rendering #aggregationPage .aggregation-table th,
    .pdf-rendering #aggregationPage .aggregation-table td { border:.65px solid #222 !important; background:white !important; color:#111 !important; padding:1mm .35mm; font-size:11px; line-height:1.05; font-weight:700; overflow:hidden; }
    .pdf-rendering #aggregationPage .aggregation-table .aggregation-group,
    .pdf-rendering #aggregationPage .aggregation-table .aggregation-subhead,
    .pdf-rendering #aggregationPage .aggregation-table .aggregation-total th,
    .pdf-rendering #aggregationPage .aggregation-table .aggregation-total td { background:white !important; color:#111 !important; }
    .pdf-rendering #aggregationPage .aggregation-table .aggregation-group { border-top:1.4px solid #111 !important; border-bottom:1.2px solid #111 !important; font-size:10.5px; font-weight:800; }
    .pdf-rendering #aggregationPage .aggregation-table .aggregation-subhead { font-size:9.6px; font-weight:800; }
    .pdf-rendering #aggregationPage .aggregation-table tr > *:first-child { border-left:1.4px solid #111 !important; }
    .pdf-rendering #aggregationPage .aggregation-table tr > *:last-child { border-right:1.4px solid #111 !important; }
    .pdf-rendering #aggregationPage .aggregation-table thead tr:first-child > * { border-top:1.4px solid #111 !important; }
    .pdf-rendering #aggregationPage .aggregation-table tfoot tr > * { border-top:1.2px solid #111 !important; border-bottom:1.4px solid #111 !important; }
    .pdf-rendering #aggregationPage .aggregation-table th:first-child,
    .pdf-rendering #aggregationPage .aggregation-table td:first-child { width:18mm; }
    .pdf-rendering #aggregationPage .aggregation-table thead tr:first-child th { height:11mm; }
    .pdf-rendering #aggregationPage .aggregation-table thead tr:nth-child(2) th { height:12mm; }
    .pdf-rendering #aggregationPage .aggregation-table tbody th,
    .pdf-rendering #aggregationPage .aggregation-table tbody td { height:13.5mm; }
    .pdf-rendering #aggregationPage .aggregation-table tfoot th,
    .pdf-rendering #aggregationPage .aggregation-table tfoot td { height:11mm; }
    .pdf-rendering #aggregationPage .aggregation-table .aggregation-denokai-cell { font-size:11.5px; line-height:1.05; }
    .pdf-rendering #aggregationPage .aggregation-table .aggregation-number { width:100%; min-height:0; border:0; border-radius:0; padding:0; font-size:12.5px; line-height:1; font-weight:900; text-align:center; box-shadow:none; background:white !important; color:#111 !important; -webkit-text-fill-color:#111 !important; }
    .pdf-rendering #aggregationPage .aggregation-table .aggregation-rate { font-size:12px; font-weight:900; }
    .pdf-rendering #aggregationPage .target-locked { display:none !important; }
    .pdf-rendering #aggregationPage .daily-summary-table { min-width:0; width:100%; }
    .pdf-rendering #aggregationPage .daily-summary-title { font-size:15px; padding:4px; }
    .pdf-rendering #aggregationPage .daily-summary-meta div { padding:4px 6px; font-size:11px; }
    .pdf-rendering #aggregationPage .daily-summary-table thead th { height:60mm; font-size:11px; padding:2mm 1mm; }
    .pdf-rendering #aggregationPage .daily-summary-table tbody th,
    .pdf-rendering #aggregationPage .daily-summary-table td { font-size:10px; padding:2mm 1mm; }
    .pdf-rendering #aggregationPage .daily-summary-number { font-size:16px; }
    .staff-header-row { margin-bottom:10px; }
    .event-roles { display:grid; grid-template-columns:repeat(3, 190px) minmax(420px, 1fr); gap:8px; margin-top:8px; font-size:13px; line-height:1.35; }
    .event-role-card { border:1px solid var(--line); border-radius:7px; background:white; padding:8px 10px; }
    .event-role-card.committee-card { padding-bottom:7px; }
    .event-role-title { color:#57336b; font-weight:700; margin-bottom:3px; }
    .event-role-names { display:grid; gap:2px; }
    .committee-list { display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:2px 12px; }
    .committee-item { display:grid; grid-template-columns:96px 1fr; gap:6px; align-items:start; min-width:0; }
    .committee-denokai { font-weight:700; color:#4f2f65; white-space:nowrap; }
    .committee-missing { color:#9b3448; font-weight:700; }
    .print-columns { columns:2 360px; column-gap:18px; }
    .print-group { break-inside:avoid; page-break-inside:avoid; margin-bottom:12px; }
    .compact-sections { display:grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap:10px 14px; }
    .compact-table table { min-width:0; }
    .meal-grid { display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:10px; align-items:start; margin-bottom:14px; }
    .meal-card table { min-width:0; }
    #mealPage .checkcol, #teaPage .checkcol { width:96px; }
    .print-only { display:none; }
    .bento-table, .tea-table { min-width:0; }
    .extra-counts { display:flex; flex-wrap:wrap; gap:8px; margin:8px 0 12px; align-items:end; }
    .extra-counts label { width:130px; }
    .parking-grid { display:grid; grid-template-columns:1fr; gap:14px; }
    .parking-table { min-width:860px; table-layout:fixed; }
    .parking-table th, .parking-table td { vertical-align:middle; }
    .parking-place-col { width:100px; }
    .parking-denokai-col { width:120px; }
    .parking-name-col { width:150px; }
    .parking-hotel-col { width:160px; }
    .parking-table input { min-height:30px; padding:4px 6px; font-size:13px; }
    .parking-panel { display:none; }
    .parking-panel.active { display:block; }
    .parking-subtabs { margin:8px 0 10px; }
    .parking-group-row th { background:#f7f2fa; color:#4b315d; text-align:left; font-weight:700; }
    .parking-assign-day { margin-bottom:16px; }
    .parking-assign-board { display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:10px; align-items:start; }
    .parking-lane { border:1px solid var(--line); border-radius:7px; background:white; min-height:120px; padding:8px; }
    .parking-lane h4 { margin:0 0 8px; color:#4b315d; }
    .parking-card-list { display:grid; gap:6px; min-height:64px; }
    .parking-card { border:1px solid #d8c5e2; border-radius:7px; background:#fff; padding:7px; cursor:grab; }
    .parking-card:active { cursor:grabbing; }
    .parking-card strong { display:block; }
    .parking-card .muted { display:block; font-size:12px; }
    .parking-card select { margin-top:6px; min-height:28px; padding:3px 6px; font-size:12px; }
    .parking-drop-active { outline:2px solid #8d55b0; outline-offset:2px; }
    .report-table table { min-width:0; max-width:420px; }
    .report-input { min-height:32px; padding:4px 6px; font-size:14px; }
    .aggregation-toolbar { display:flex; flex-wrap:wrap; gap:10px; align-items:end; margin-bottom:10px; }
    .aggregation-toolbar label { width:220px; }
    .target-locked { display:block; margin-top:2px; font-size:10px; color:#8e4155; white-space:nowrap; }
    .aggregation-table { min-width:2140px; table-layout:fixed; }
    .aggregation-table th, .aggregation-table td { text-align:center; padding:5px 6px; font-size:12px; overflow-wrap:normal; overflow:hidden; }
    .aggregation-table th:first-child:not(.aggregation-subhead), .aggregation-table td:first-child { position:static; width:118px; text-align:left; background:white; }
    .aggregation-table thead th:first-child:not(.aggregation-subhead), .aggregation-table tfoot th:first-child { background:#ddedf7; color:#263d55; }
    .aggregation-table .aggregation-group { background:#ddedf7; color:#263d55; text-align:center; }
    .table-wrap .aggregation-table th.aggregation-subhead { background:#eef7fc; color:#263d55; text-align:center; }
    .table-wrap .aggregation-table th.aggregation-band-a.aggregation-group,
    .table-wrap .aggregation-table th.aggregation-band-a.aggregation-subhead { background:#e2f1fa; }
    .table-wrap .aggregation-table td.aggregation-band-a { background:#f7fcff; }
    .table-wrap .aggregation-table th.aggregation-band-b.aggregation-group,
    .table-wrap .aggregation-table th.aggregation-band-b.aggregation-subhead { background:#f1e8f7; }
    .table-wrap .aggregation-table td.aggregation-band-b { background:#fffaff; }
    .aggregation-denokai-head { display:grid; grid-template-columns:minmax(0, 1fr) 28px; gap:6px; align-items:center; width:100%; }
    .aggregation-denokai-head span:first-child { text-align:left; }
    .aggregation-denokai-head span:last-child { text-align:right; white-space:nowrap; }
    .aggregation-denokai-cell { display:grid; grid-template-columns:minmax(0, 1fr) 28px; gap:6px; align-items:center; width:100%; }
    .aggregation-denokai-name { text-align:left; white-space:nowrap; overflow-wrap:normal; }
    .aggregation-altar-count { text-align:right; white-space:nowrap; }
    .aggregation-number-wrap { display:block; width:100%; max-width:76px; margin:0 auto; }
    .aggregation-table .aggregation-number { width:100%; min-width:0; min-height:28px; padding:2px 5px; text-align:right; font-size:13px; font-weight:700; border:1px solid #c1cee1; border-radius:6px; background:#eef4fd; color:#151923; box-shadow:inset 0 0 0 1px #e5ecf7; }
    .table-wrap .aggregation-table td.aggregation-band-a .aggregation-number { background:#eef7fc; }
    .table-wrap .aggregation-table td.aggregation-band-b .aggregation-number { background:#fbf4ff; }
    .aggregation-unit { color:#3d4756; font-weight:700; white-space:nowrap; }
    .aggregation-table .aggregation-number::-webkit-outer-spin-button,
    .aggregation-table .aggregation-number::-webkit-inner-spin-button { -webkit-appearance:none; margin:0; }
    .aggregation-table .aggregation-number { appearance:textfield; -moz-appearance:textfield; }
    .aggregation-table .aggregation-rate { color:#40638a; font-weight:700; white-space:nowrap; }
    .aggregation-table .aggregation-total th, .aggregation-table .aggregation-total td { background:#eef4fd; font-weight:700; }
    .aggregation-table input[disabled] { border-color:transparent; background:transparent; color:var(--ink); -webkit-text-fill-color:var(--ink); opacity:1; }
    .aggregation-subtabs { margin-bottom:10px; }
    .aggregation-panel { display:none; }
    .aggregation-panel.active { display:block; }
    .aggregation-print-title { display:none; }
    .temple-summary { margin-top:14px; }
    .temple-summary table { min-width:1160px; table-layout:fixed; }
    .temple-summary th, .temple-summary td { text-align:center; padding:6px 7px; font-size:13px; }
    .temple-summary .temple-heading th { background:#dff0fa; color:#263d55; }
    .temple-summary .temple-target th, .temple-summary .temple-target td { background:#fafafa; font-weight:700; }
    .temple-summary .temple-value { font-size:18px; font-weight:700; color:#201829; }
    .temple-summary .temple-unit { display:block; text-align:right; font-size:11px; font-weight:400; color:#4f4658; }
    .daily-summary { color:#111; background:white; }
    .daily-summary-title { border:1px solid #111; border-bottom:0; text-align:center; font-size:18px; font-weight:700; padding:7px; }
    .daily-summary-meta { display:grid; grid-template-columns:1fr 1fr 1fr; border:1px solid #111; border-bottom:0; }
    .daily-summary-meta div { padding:7px 10px; border-right:1px solid #111; font-size:15px; }
    .daily-summary-meta div:last-child { border-right:0; }
    .daily-summary-table { width:100%; min-width:980px; border-collapse:collapse; table-layout:fixed; background:white; }
    .daily-summary-table th,
    .daily-summary-table td { border:1px solid #111; background:white !important; color:#111; text-align:center; vertical-align:middle; padding:6px; }
    .daily-summary-table thead th { height:140px; font-size:15px; font-weight:500; writing-mode:vertical-rl; text-orientation:mixed; line-height:1.35; }
    .daily-summary-table thead th:first-child { writing-mode:horizontal-tb; width:72px; }
    .daily-summary-table tbody th { font-size:15px; font-weight:500; width:72px; }
    .daily-summary-number { display:block; font-size:20px; font-weight:700; line-height:1.2; }
    .daily-summary-unit { display:block; text-align:right; font-size:11px; font-weight:400; }
    .daily-summary-note { border:1px solid #111; border-top:0; padding:6px 8px; font-size:13px; color:#111; }
    .arrangement-table { min-width:1120px; table-layout:fixed; }
    .arrangement-table th, .arrangement-table td { vertical-align:top; }
    .arrangement-table thead th { text-align:center; vertical-align:middle; white-space:nowrap; overflow-wrap:normal; }
    .arrangement-row-blue > th,
    .arrangement-row-blue > td,
    .arrangement-row-blue .arrangement-detail-cell,
    .arrangement-row-blue .arrangement-detail-list,
    .arrangement-row-blue .arrangement-note { background:#f7fcff; }
    .arrangement-row-purple > th,
    .arrangement-row-purple > td,
    .arrangement-row-purple .arrangement-detail-cell,
    .arrangement-row-purple .arrangement-detail-list,
    .arrangement-row-purple .arrangement-note { background:#fffaff; }
    .arrangement-row-blue .arrangement-add { background:#f7fcff; color:#4d3260; }
    .arrangement-row-purple .arrangement-add { background:#fffaff; color:#4d3260; }
    .arrangement-has-details > th,
    .arrangement-has-details > td:not(.arrangement-detail-cell) { vertical-align:middle; }
    .arrangement-category { white-space:nowrap; overflow-wrap:normal; vertical-align:top; }
    .arrangement-date { width:92px; }
    .arrangement-table input, .arrangement-table select, .arrangement-table textarea { min-height:30px; padding:4px 6px; font-size:13px; }
    .arrangement-table textarea { resize:vertical; }
    .arrangement-detail-cell { padding:0 !important; width:100%; }
    .arrangement-detail-list { display:grid; gap:0; width:100%; min-width:0; }
    .arrangement-detail-row { display:grid; grid-template-columns:minmax(0, .8fr) 76px minmax(0, .65fr) minmax(0, 2fr); gap:0; align-items:stretch; width:100%; min-width:0; border-bottom:1px solid #d8c5e2; }
    .arrangement-detail-row > input,
    .arrangement-detail-row > span,
    .arrangement-detail-row > button { border-radius:0; border:0; border-right:1px solid #d8c5e2; background:transparent; min-width:0; }
    .arrangement-detail-row > textarea,
    .water-detail-row > textarea,
    .arrangement-note { border-radius:0; border:0; background:transparent; resize:vertical; width:100%; min-width:0; min-height:30px; display:block; }
    .arrangement-detail-row > textarea:focus::placeholder,
    .water-detail-row > textarea:focus::placeholder,
    .arrangement-note:focus::placeholder { color:transparent; }
    .arrangement-category-input { min-height:30px; border:0; border-radius:0; background:transparent; padding:4px 6px; font:inherit; font-weight:700; }
    .arrangement-category-add { width:100%; margin-top:8px; }
    .water-detail-head,
    .water-detail-row { display:grid; grid-template-columns:minmax(0, .7fr) repeat(3, minmax(54px, 68px)) minmax(0, .65fr) minmax(0, 2fr); gap:0; align-items:stretch; width:100%; min-width:0; border-bottom:1px solid #d8c5e2; }
    .water-detail-head { background:#eadcf1; color:#3f2d4a; font-weight:700; }
    .water-detail-head span,
    .water-detail-row > input,
    .water-detail-row > span,
    .water-detail-row > textarea { border-radius:0; border:0; border-right:1px solid #d8c5e2; background:transparent; min-width:0; min-height:30px; padding:4px 6px; }
    .water-detail-head span:last-child,
    .water-detail-row > textarea { border-right:0; }
    .water-detail-head span { text-align:center; }
    .water-detail-head small { display:block; font-size:11px; line-height:1.05; }
    .arrangement-quantity-wrap { position:relative; display:block; }
    .arrangement-quantity-wrap input { padding-right:22px; text-align:right; }
    .arrangement-quantity-wrap input::-webkit-outer-spin-button,
    .arrangement-quantity-wrap input::-webkit-inner-spin-button { -webkit-appearance:none; margin:0; }
    .arrangement-quantity-wrap input { appearance:textfield; -moz-appearance:textfield; }
    .arrangement-detail-unit { position:absolute; right:6px; bottom:2px; color:#6f6276; font-size:10px; line-height:1; pointer-events:none; }
    .arrangement-add { width:100%; padding:6px 8px; border-radius:0; }
    .shuttle-options { grid-column:1 / -1; display:grid; grid-template-columns:repeat(auto-fit, minmax(180px, 1fr)); gap:10px; }
    .shuttle-table table { min-width:0; table-layout:fixed; }
    .shuttle-namecol { width:auto; }
    .shuttle-timecol { width:92px; white-space:nowrap; overflow-wrap:normal; }
    .shuttle-typecol { width:78px; white-space:nowrap; overflow-wrap:normal; }
    .bento-count::placeholder { color:var(--ink); opacity:1; }
    .external-form { display:grid; gap:10px; margin-bottom:14px; }
    .external-summary-row td { background:var(--external-bg) !important; }
    .external-summary-first td { border-top:3px solid var(--external-line); }
    .external-heading th { background:var(--external-head) !important; border-top:3px solid var(--external-line); color:var(--external-ink); }
    .lead-input { min-height:30px; padding:4px 6px; font-size:12px; border-radius:4px; }
    .staff-names { display:block; }
    .staff-name { display:inline; white-space:nowrap; }
    .staff-sep { display:inline; }
    .copy-name { cursor:pointer; text-decoration:underline; text-decoration-color:#d6bce5; text-underline-offset:2px; }
    .ritual-period-tabs { margin-bottom:10px; }
    .ritual-staff-table { min-width:760px !important; }
    .ritual-role-col { width:180px; }
    .ritual-members-input { width:100%; min-height:38px; border:0; border-radius:0; padding:2px; resize:vertical; font:inherit; background:transparent; line-height:1.45; }
    .ritual-candidates { display:flex; flex-wrap:wrap; gap:5px; align-items:center; }
    .ritual-candidate { border:1px solid #d8c7df; border-radius:7px; background:#f1e6f7; color:#4b315d; padding:5px 8px; font-size:12px; line-height:1.25; }
    .ritual-candidate-detail { color:#75687c; font-size:11px; }
    .ritual-section-row th { background:#e3f3fb; text-align:center; }
    .ritual-myo-role { background:#e3f3fb !important; }
    .ritual-ken-role { background:#eadcf1 !important; }
    .ritual-kon-role { background:#f7ddeb !important; }
    .meeting-toolbar { display:flex; flex-wrap:wrap; gap:8px; align-items:end; margin-bottom:10px; }
    .meeting-toolbar label { width:220px; }
    .meeting-form { display:grid; grid-template-columns:160px minmax(220px, 1fr) auto auto; gap:8px; align-items:end; margin-bottom:10px; }
    .meeting-topic-form { display:grid; grid-template-columns:64px minmax(150px, .8fr) minmax(220px, 1.2fr) auto; gap:8px; align-items:end; margin-bottom:10px; }
    .meeting-topic-table { min-width:760px; }
    .meeting-topic-table th, .meeting-topic-table td { vertical-align:middle; }
    .meeting-topic-table .actions { width:84px; }
    .meeting-answer-table { min-width:980px; table-layout:fixed; }
    .meeting-answer-table th, .meeting-answer-table td { vertical-align:top; }
    .meeting-answer-table th:first-child, .meeting-answer-table td:first-child { width:120px; }
    .meeting-answer-input { width:100%; min-height:72px; border:1px solid #d8c7df; border-radius:7px; padding:7px 8px; resize:vertical; font:inherit; background:white; }
    .meeting-decisions-input { width:100%; min-height:120px; border:1px solid #d8c7df; border-radius:7px; padding:8px 10px; resize:vertical; font:inherit; background:white; }
    .meeting-print-title { display:none; }
    .meeting-print-answer { display:none; white-space:pre-wrap; word-break:break-word; }
    .meeting-print-decisions { display:none; white-space:pre-wrap; border:1px solid #111; padding:2mm; min-height:28mm; color:#111; }
    .misc-toolbar { display:flex; justify-content:space-between; gap:10px; align-items:center; flex-wrap:wrap; margin:10px 0; }
    .general-subtabs { margin:10px 0; }
    .general-panel { display:none; }
    .general-panel.active { display:block; }
    .general-print-title, .general-print-cell { display:none; }
    .misc-table { min-width:1080px; table-layout:fixed; }
    .misc-table th, .misc-table td { vertical-align:top; }
    .misc-table input, .misc-table select, .misc-table textarea { width:100%; min-height:34px; padding:6px 8px; }
    .misc-table textarea { min-height:54px; resize:vertical; }
    .misc-table .narrow { width:70px; }
    .misc-table .category-col { width:110px; }
    .misc-table .timing-col { width:120px; }
    .misc-table .handler-col { width:130px; }
    .misc-table .status-col { width:110px; }
    .misc-table .actions { width:76px; }
    .schedule-table { min-width:1040px; table-layout:fixed; }
    .schedule-table input, .schedule-table select, .schedule-table textarea,
    .timetable-table input, .timetable-table select, .timetable-table textarea { width:100%; min-height:34px; padding:6px 8px; }
    .schedule-table textarea, .timetable-table textarea { min-height:54px; resize:vertical; }
    .timetable-table { min-width:860px; table-layout:fixed; }
    .reference-group { border:1px solid var(--line); border-radius:7px; background:white; margin-top:10px; overflow:hidden; }
    .reference-group-toggle { width:100%; display:flex; justify-content:space-between; align-items:center; gap:10px; border-radius:0; background:white; color:var(--ink); border-bottom:1px solid var(--line); text-align:left; }
    .reference-group-toggle span:first-child { font-size:15px; }
    .reference-group-body { display:none; padding:0; }
    .reference-group.open .reference-group-body { display:block; }
    .reference-table { min-width:720px; }
    .reference-table th, .reference-table td { vertical-align:middle; }
    .reference-title-link { color:#4b315d; font-weight:700; text-decoration:underline; text-decoration-color:#cbb1d8; text-underline-offset:3px; }
    .reference-drop { border:2px dashed #aa95b7; padding:16px; margin:10px 0; background:white; }
    .reference-drop.dragging { border-color:#533366; background:#f7f2fa; }
    .reference-upload-fields { display:flex; gap:10px; flex-wrap:wrap; align-items:end; margin-top:10px; }
    .reference-upload-fields label { width:180px; }
    .reference-files { margin:8px 0; }
    .nari-cell-input { width:100%; min-height:42px; border:0; border-radius:0; padding:2px; resize:vertical; font:inherit; background:transparent; }
    .nari-table { min-width:760px !important; table-layout:fixed; border-collapse:separate !important; border-spacing:0; }
    .nari-table th, .nari-table td { border:0 !important; border-right:1px solid #9b9b9b !important; border-bottom:1px solid #9b9b9b !important; }
    .nari-table th:first-child, .nari-table td:first-child { border-left:1px solid #9b9b9b !important; }
    .nari-table thead th { border-top:1px solid #9b9b9b !important; }
    .staff-members-input { width:100%; min-height:34px; border:0; border-radius:0; padding:2px; resize:vertical; font:inherit; background:transparent; line-height:1.45; }
    .page-break-before { break-before:page; page-break-before:always; }
    .shuttle-grid { display:grid; grid-template-columns:1fr 1fr; gap:10px 14px; }
    .reception-grid { display:grid; grid-template-columns:1fr 1fr; gap:14px; }
    .reception-list { columns:2; column-gap:18px; }
    .reception-group { break-inside:avoid; page-break-inside:avoid; margin-bottom:10px; }
    .reception-group-title { display:flex; justify-content:space-between; gap:8px; font-weight:700; color:#4f2f65; border-bottom:1px solid #bca7c8; margin-bottom:4px; }
    .reception-count { color:#6f6276; font-weight:600; white-space:nowrap; }
    .reception-name { display:grid; grid-template-columns:1fr; align-items:center; border-bottom:1px solid #e2d6e8; padding:3px 0; white-space:nowrap; }
    .reception-check { display:none; }
    .denokai-section h3 { margin:12px 0 4px; }
    .denokai-section + .denokai-section { margin-top:18px; }
    @media print {
      @page { size:A4 portrait; margin:7mm; }
      header, .top-tabs, .tabs, button, .print-actions, .pdf-button { display:none !important; }
      main { display:block; padding:0; max-width:none; }
      section.page { display:none !important; border:0; padding:0; }
      section.page.active { display:block !important; }
      * { box-shadow:none !important; text-shadow:none !important; }
      body, section, .card, .table-wrap, th, td, tr, input, select, textarea, .check, .subopts { background:white !important; color:#111 !important; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
      .table-wrap { overflow:visible; border:0; }
      table { min-width:0; border-collapse:collapse; }
      th, td { border:1px solid #111 !important; padding:3px 4px; font-size:10px; line-height:1.2; font-weight:400; }
      input, select, textarea { border:0 !important; border-radius:0 !important; color:#111 !important; -webkit-text-fill-color:#111 !important; }
      #miscPage h2 { display:none !important; }
      #miscPage .muted, #miscPage .misc-toolbar, #miscPage .general-subtabs { display:none !important; }
      #miscPage .general-panel:not(.active) { display:none !important; }
      #miscPage .general-print-title { display:block; text-align:center; font-size:15px; font-weight:700; margin:0 0 4mm; color:#111; }
      #miscPage .table-wrap { overflow:visible; border:0; }
      #miscPage table { width:100%; min-width:0; border:1px solid #111; border-collapse:collapse; table-layout:fixed; }
      #miscPage th, #miscPage td { border:1px solid #111 !important; background:white !important; color:#111 !important; padding:2mm; font-size:10px; line-height:1.35; vertical-align:top; }
      #miscPage input, #miscPage select, #miscPage textarea { display:none !important; }
      #miscPage .general-print-cell { display:block; white-space:pre-wrap; word-break:break-word; }
      #miscPage .narrow, #miscPage td:first-child, #miscPage th:first-child { display:none !important; }
      #miscPage .actions { display:none !important; }
      #miscPage .schedule-table .category-col { width:23mm; }
      #miscPage .schedule-table .timing-col { width:22mm; }
      #miscPage .schedule-table .handler-col { width:23mm; }
      #miscPage .schedule-table .status-col { width:20mm; }
      #miscPage .timetable-table .timing-col { width:20mm; }
      .print-columns { columns:2 86mm; column-gap:8mm; }
      .print-group { break-inside:avoid; page-break-inside:avoid; }
      .compact-sections, .meal-grid { grid-template-columns:1fr 1fr; gap:4mm; }
      #mealPage h2 { font-size:15px; margin-bottom:4mm; }
      #mealPage h3 { margin:2mm 0; font-size:12px; }
      #mealPage .meal-card { break-inside:avoid; page-break-inside:avoid; }
      #mealPage .meal-previous_dinner .table-wrap, #mealPage .meal-event_breakfast .table-wrap { display:none; }
      #mealPage .meal-previous_lunch { grid-column:1 / -1; }
      #mealPage .meal-previous_lunch .table-wrap { display:none; }
      #mealPage .meal-event-period { break-before:page; page-break-before:always; }
      #mealPage .print-only { display:block; }
      .meal-print-list { columns:3; column-gap:5mm; font-size:10px; line-height:1.25; }
      .meal-print-group { break-inside:avoid; page-break-inside:avoid; margin:0 0 2.5mm; border-left:1px solid #999; border-right:1px solid #999; border-top:1px solid #999; }
      .meal-print-group + .meal-print-group { margin-top:2mm; }
      .meal-print-group-title { display:grid; grid-template-columns:1fr 14mm; gap:0; font-weight:600; color:#222; border-bottom:1px solid #999; margin:0; }
      .meal-print-group-title span { padding:1mm 1.2mm; }
      .meal-print-group-title span:last-child { text-align:right; border-left:1px solid #999; white-space:nowrap; }
      #mealPage .checkcol, #teaPage .checkcol { width:24mm; }
      .meal-print-item { break-inside:avoid; page-break-inside:avoid; display:grid; grid-template-columns:1fr 14mm; gap:0; align-items:stretch; border-bottom:1px solid #bbb; padding:0; white-space:nowrap; }
      .meal-print-item span:first-child { padding:1mm 1.2mm; }
      .meal-print-denokai { color:#6f6276; font-size:8.5px; }
      .meal-print-check { display:block; min-height:5mm; border-left:1px solid #999; }
      #receptionPage h2 { font-size:15px; margin-bottom:3mm; }
      #receptionPage .reception-grid { display:block; }
      .reception-grid { grid-template-columns:1fr 1fr; gap:5mm; }
      .reception-day + .reception-day { break-before:page; page-break-before:always; }
      .reception-list { columns:2; column-gap:6mm; font-size:10px; line-height:1.25; }
      .reception-group { break-inside:avoid; page-break-inside:avoid; margin-bottom:2mm; border:1px solid #777; }
      .reception-group-title { display:grid; grid-template-columns:1fr 12mm; gap:0; margin:0; color:#222; border-bottom:1px solid #777; }
      .reception-group-title span { padding:1mm; }
      .reception-group-title span:last-child { text-align:center; border-left:1px solid #777; }
      .reception-name { grid-template-columns:1fr 12mm; gap:0; padding:0; border-bottom:1px solid #999; }
      .reception-name:last-child { border-bottom:0; }
      .reception-name span:first-child { padding:1.2mm 1mm; }
      .reception-check { display:block; align-self:stretch; min-height:5mm; border-left:1px solid #777; background:white; }
      .shuttle-grid { grid-template-columns:1fr 1fr; gap:4mm; }
      #staffPage h2 { font-size:13px; margin-bottom:3mm; }
      #staffPage .staff-header-row { margin-bottom:3mm; }
      #staffPage .event-roles { grid-template-columns:28mm 32mm 28mm minmax(0, 1fr); gap:2mm; font-size:8.5px; line-height:1.25; }
      #staffPage .event-role-card { padding:2mm; border-radius:2mm; min-width:0; overflow:hidden; }
      #staffPage .event-role-title { margin-bottom:1mm; }
      #staffPage .committee-list { grid-template-columns:1fr 1fr; gap:.5mm 2mm; }
      #staffPage .committee-item { grid-template-columns:14mm minmax(0, 1fr); gap:1mm; }
      #staffPage .committee-denokai { white-space:nowrap; }
      .lead-input { border:0; padding:0; min-height:0; font-size:10px; }
      #aggregationPage { break-before:auto; page-break-before:auto; }
      #aggregationPage h2 { display:none !important; }
      #aggregationPage .aggregation-print-title { display:grid; grid-template-columns:1fr auto 1fr; align-items:end; margin:0 0 3mm; color:#111; font-weight:700; }
      #aggregationPage .aggregation-print-title-main { grid-column:2; text-align:center; font-size:14px; letter-spacing:0; }
      #aggregationPage .aggregation-print-date { grid-column:3; justify-self:end; font-size:8px; font-weight:500; }
      #aggregationPage .aggregation-toolbar, #aggregationPage .aggregation-subtabs, #aggregationPage .muted { display:none !important; }
      #aggregationPage .aggregation-panel:not(.active) { display:none !important; }
      #aggregationPage .table-wrap { overflow:visible; }
      #aggregationPage .aggregation-table { width:100%; min-width:0; table-layout:fixed; border:1.4px solid #111; }
      #aggregationPage .aggregation-table th, #aggregationPage .aggregation-table td { border:.65px solid #222 !important; background:white !important; color:#111 !important; padding:1mm .35mm; font-size:11px; line-height:1.05; font-weight:700; overflow:hidden; }
      #aggregationPage .aggregation-table .aggregation-group,
      #aggregationPage .aggregation-table .aggregation-subhead,
      #aggregationPage .aggregation-table .aggregation-total th,
      #aggregationPage .aggregation-table .aggregation-total td { background:white !important; color:#111 !important; }
      #aggregationPage .aggregation-table .aggregation-group { border-top:1.4px solid #111 !important; border-bottom:1.2px solid #111 !important; font-size:10.5px; font-weight:800; }
      #aggregationPage .aggregation-table .aggregation-subhead { font-size:9.6px; font-weight:800; }
      #aggregationPage .aggregation-table tr > *:first-child { border-left:1.4px solid #111 !important; }
      #aggregationPage .aggregation-table tr > *:last-child { border-right:1.4px solid #111 !important; }
      #aggregationPage .aggregation-table thead tr:first-child > * { border-top:1.4px solid #111 !important; }
      #aggregationPage .aggregation-table tfoot tr > * { border-top:1.2px solid #111 !important; border-bottom:1.4px solid #111 !important; }
      #aggregationPage .aggregation-table th:first-child, #aggregationPage .aggregation-table td:first-child { position:static; width:18mm; }
      #aggregationPage .aggregation-table thead tr:first-child th { height:11mm; }
      #aggregationPage .aggregation-table thead tr:nth-child(2) th { height:12mm; }
      #aggregationPage .aggregation-table tbody th,
      #aggregationPage .aggregation-table tbody td { height:13.5mm; }
      #aggregationPage .aggregation-table tfoot th,
      #aggregationPage .aggregation-table tfoot td { height:11mm; }
      #aggregationPage .aggregation-table .aggregation-denokai-cell { font-size:11.5px; line-height:1.05; }
      #aggregationPage .aggregation-table .aggregation-number { width:100%; min-height:0; border:0; border-radius:0; padding:0; font-size:12.5px; line-height:1; font-weight:900; text-align:center; box-shadow:none; background:white !important; color:#111 !important; -webkit-text-fill-color:#111 !important; }
      #aggregationPage .aggregation-table .aggregation-rate { font-size:12px; font-weight:900; }
      #aggregationPage .target-locked { display:none !important; }
      #aggregationPage .temple-summary { display:none !important; }
      #aggregationPage .temple-summary table { min-width:0; width:100%; }
      #aggregationPage .temple-summary th, #aggregationPage .temple-summary td { padding:1mm .8mm; font-size:6.6px; line-height:1.1; }
      #aggregationPage .temple-summary .temple-value { font-size:8px; }
      #aggregationPage .temple-summary .temple-unit { font-size:5.8px; }
      #aggregationPage .daily-summary-table { min-width:0; width:100%; }
      #aggregationPage .daily-summary-title { font-size:15px; padding:4px; }
      #aggregationPage .daily-summary-meta div { padding:4px 6px; font-size:11px; }
      #aggregationPage .daily-summary-table thead th { height:60mm; font-size:11px; padding:2mm 1mm; }
      #aggregationPage .daily-summary-table tbody th,
      #aggregationPage .daily-summary-table td { font-size:10px; padding:2mm 1mm; }
      #aggregationPage .daily-summary-number { font-size:16px; }
      #arrangementPage h2 { font-size:14px; margin-bottom:2mm; }
      #arrangementPage .muted { display:none !important; }
      #arrangementPage .table-wrap { overflow:visible; }
      #arrangementPage .arrangement-table { width:100%; min-width:0; table-layout:fixed; }
      #arrangementPage .arrangement-table th, #arrangementPage .arrangement-table td { padding:1mm; font-size:7px; line-height:1.12; overflow:hidden; }
      #arrangementPage .arrangement-category { width:18mm; }
      #arrangementPage .arrangement-date { width:18mm; }
      #arrangementPage .arrangement-table input,
      #arrangementPage .arrangement-table textarea { min-height:0; border:0; padding:0; font-size:7px; background:transparent; box-shadow:none; }
      #arrangementPage .arrangement-detail-list { gap:.8mm; }
      #arrangementPage .arrangement-detail-row { grid-template-columns:minmax(0, .9fr) 11mm minmax(0, .65fr) minmax(0, 1.3fr); gap:0; }
      #arrangementPage .water-detail-head,
      #arrangementPage .water-detail-row { grid-template-columns:minmax(0, .8fr) repeat(3, 11mm) minmax(0, .7fr) minmax(0, 1.25fr); gap:0; }
      #arrangementPage .water-detail-head span,
      #arrangementPage .water-detail-row > input,
      #arrangementPage .water-detail-row > span,
      #arrangementPage .water-detail-row > textarea { min-height:0; padding:.7mm; font-size:6.5px; }
      #arrangementPage .arrangement-add { display:none !important; }
      #arrangementPage .arrangement-detail-unit { right:1mm; bottom:.2mm; font-size:5.8px; }
      #meetingPage h2 { display:none !important; }
      #meetingPage .meeting-print-title { display:block; text-align:center; font-size:15px; font-weight:700; margin:0 0 4mm; color:#111; }
      #meetingPage .meeting-toolbar, #meetingPage .meeting-admin, #meetingPage .meeting-topic-admin, #meetingPage .meeting-decisions-input { display:none !important; }
      #meetingPage .table-wrap { overflow:visible; border:0; }
      #meetingPage .meeting-answer-table { width:100%; min-width:0; border:1px solid #111; border-collapse:collapse; table-layout:fixed; background:white; }
      #meetingPage .meeting-answer-table th,
      #meetingPage .meeting-answer-table td { border:1px solid #111 !important; background:white !important; color:#111 !important; padding:2mm; font-size:9px; line-height:1.25; min-height:0; vertical-align:top; }
      #meetingPage .meeting-answer-table th:first-child,
      #meetingPage .meeting-answer-table td:first-child { width:24mm; }
      #meetingPage .meeting-answer-input { display:none !important; }
      #meetingPage .meeting-print-answer { display:block; }
      #meetingPage .meeting-print-decisions { display:block; font-size:10px; line-height:1.35; }
      #meetingPage .meeting-attachments { display:none !important; }
    }
    @media (max-width: 700px) {
      main { padding:8px; }
      body.full-width main { padding:8px; }
      #ritualStaffPage, #ritualStaffStandalone { min-width:0; }
      #ritualStaffPage .ritual-staff-table { min-width:0 !important; width:100%; }
      #ritualStaffPage .ritual-role-col { width:26%; }
      #ritualStaffPage .ritual-staff-table th,
      #ritualStaffPage .ritual-staff-table td { padding:6px 4px; overflow-wrap:anywhere; }
      #ritualStaffPage .ritual-candidate { max-width:100%; white-space:normal; overflow-wrap:anywhere; }
      body.arrangement-wide main { padding:8px 0; }
      body.arrangement-wide #arrangementPage { padding:8px 0; }
      body.arrangement-wide #arrangementPage h2,
      body.arrangement-wide #arrangementPage .muted,
      body.arrangement-wide #arrangementPage .print-actions,
      body.arrangement-wide #arrangementPage .arrangement-category-add { margin-left:8px; margin-right:8px; width:calc(100% - 16px); }
      section { padding:9px; }
      .participant-basic-grid { grid-template-columns:1fr; }
      .checkgrid { grid-template-columns:1fr; }
      .dept-option-block .subopts { grid-column:auto; }
      .committee-toggle { justify-content:flex-start; }
      .top-tabs, .tabs { gap:6px; }
      .tab { padding:8px 10px; font-size:13px; }
      h2 { font-size:16px; }
      h3 { font-size:14px; }
      table { min-width:560px; }
      th, td { padding:6px 7px; font-size:13px; line-height:1.3; }
      th { font-size:13px; }
      .external-page input, .external-page select { min-height:46px; font-size:17px; }
      .checkcol { width:42px; }
      .medium { width:90px; }
      .widecol { width:130px; }
      .meal-grid, .shuttle-grid { grid-template-columns:1fr; gap:10px; }
      .meal-card table, .tea-table, .bento-table, .shuttle-table table, .report-table table, .side-table table { min-width:0; }
      .tea-table th:nth-child(1), .tea-table td:nth-child(1),
      .bento-table th:nth-child(1), .bento-table td:nth-child(1) { width:62px; }
      .tea-table th:nth-child(2), .tea-table td:nth-child(2),
      .bento-table th:nth-child(2), .bento-table td:nth-child(2) { width:86px; }
      .tea-table th:nth-child(3), .tea-table td:nth-child(3),
      .bento-table th:nth-child(3), .bento-table td:nth-child(3) { width:48px; white-space:nowrap; overflow-wrap:normal; }
      .tea-table th:nth-child(4), .tea-table td:nth-child(4),
      .bento-table th:nth-child(4), .bento-table td:nth-child(4) { width:70px; white-space:nowrap; overflow-wrap:normal; }
      .tea-table th:nth-child(5), .tea-table td:nth-child(5),
      .bento-table th:nth-child(5), .bento-table td:nth-child(5) { width:42px; }
      .report-input { min-height:28px; padding:2px 4px; font-size:12px; }
      .aggregation-toolbar label { width:100%; }
      .aggregation-table { min-width:1700px; }
      .aggregation-table th:first-child, .aggregation-table td:first-child { position:static; width:118px; }
      .aggregation-table thead th:first-child, .aggregation-table tfoot th:first-child { z-index:auto; }
      body:has(#aggregationPage.active) header { position:static; }
      .extra-counts label { width:110px; }
      .shuttle-timecol { width:72px; }
      .shuttle-typecol { width:54px; }
      .staff-name { display:block; white-space:normal; }
      .staff-sep { display:none; }
      .event-roles { min-width:0; grid-template-columns:1fr; }
      .committee-list { grid-template-columns:1fr; }
    }
    @media (min-width: 980px) { .input-layout { grid-template-columns: minmax(0, 1fr) minmax(420px, .9fr); } }
    @media (max-width: 979px) { .dept-option-block .subopts { grid-column:auto; } }
    @media (min-width: 900px) { main { grid-template-columns: 1fr 1fr; } .wide { grid-column:1 / -1; } }
  </style>
</head>
<body>
  <header><h1>${EVENT_NAME}</h1><div class="muted">前日 ${PREVIOUS_DAY} / 当日 ${EVENT_DAY}</div></header>
  <main>
    <nav class="top-tabs wide" id="mainTabs">
      <button class="tab" data-page="recruitmentPage">募集<span id="recruitmentBadge" class="recruitment-badge" hidden></span></button>
      <button class="tab active" data-page="inputPage">参加入力</button>
      <button class="tab external-tab" data-page="externalInputPage">参加入力（他聖院）</button>
      <button class="tab" data-page="denokaiPage">伝道会別一覧</button>
      <button class="tab" data-page="allPage">全体一覧</button>
      <button class="tab" data-page="staffPage">スタッフ表</button>
      <button class="tab" data-page="ritualStaffPage">儀式スタッフ表</button>
      <button class="tab" data-page="nariStaffPage">鳴り護摩スタッフ表</button>
      <button class="tab" data-page="receptionPage">受付名簿</button>
      <button class="tab" data-page="mealPage">食事一覧</button>
      <button class="tab" data-page="teaPage">仙丹茶一覧</button>
      <button class="tab" data-page="shuttlePage">送迎一覧</button>
      <button class="tab" data-page="aggregationPage">集計</button>
      <button class="tab" data-page="arrangementPage">手配・届け出</button>
      <button class="tab" data-page="parkingPage">駐車場</button>
      <button class="tab" data-page="miscPage">総務</button>
      <button class="tab" data-page="meetingPage">会議資料</button>
      <button class="tab" data-page="reportPage">報告書用</button>
      <button class="tab" data-page="referencePage">参考資料</button>
    </nav>
    <section id="inputPage" class="page active wide">
      <div class="input-layout">
        <div>
          <h2>参加者入力</h2>
          <form id="form" autocomplete="off">
            <input type="hidden" id="participantId">
            <div class="participant-basic-grid">
              <div><label>伝道会</label><select id="denokai"></select></div>
              <div><label>氏名</label><input id="name" required></div>
              <label class="committee-toggle">実行委員 <input type="checkbox" id="executiveCommittee"></label>
            </div>
            <div id="periodForms"></div>
            <div class="row" style="margin-top:14px">
              <button type="submit">保存</button>
              <button type="button" class="secondary" id="reset">新規入力</button>
            </div>
          </form>
        </div>
        <div>
          <h2>登録一覧</h2>
          <div id="inputSideList"></div>
        </div>
      </div>
    </section>
    <section id="externalInputPage" class="page wide external-page">
      <h2>参加入力（他聖院）</h2>
      <form id="externalForm" class="external-form" autocomplete="off">
        <input type="hidden" id="externalId">
        <div class="grid">
          <div><label>聖院名</label><select id="externalSeiin" required></select></div>
          <div><label>伝道会名</label><select id="externalDenokai" required></select></div>
        </div>
        <h3>前日</h3>
        <div class="grid">
          <div><label>参加人数</label><input type="number" min="0" id="externalPrevParticipants" value="0"></div>
          <div><label>昼食</label><input type="number" min="0" id="externalPrevLunch" value="0"></div>
          <div><label>夕食</label><input type="number" min="0" id="externalPrevDinner" value="0"></div>
          <div><label>送迎人数</label><input type="number" min="0" id="externalPrevShuttle" value="0"></div>
          <div><label>移動手段</label><select id="externalPrevTransport" data-external-transport="previous"><option value="none">申告なし</option><option value="shuttle">送迎希望</option></select></div>
          <div class="shuttle-options" data-external-shuttle-box="previous">
            <div><label>迎え</label><select id="externalPrevOutbound"></select></div>
            <div><label>送り</label><select id="externalPrevReturn"></select></div>
          </div>
        </div>
        <h3>当日</h3>
        <div class="grid">
          <div><label>参加人数</label><input type="number" min="0" id="externalEventParticipants" value="0"></div>
          <div><label>朝食</label><input type="number" min="0" id="externalEventBreakfast" value="0"></div>
          <div><label>弁当</label><input type="number" min="0" id="externalEventLunch" value="0"></div>
          <div><label>仙丹茶</label><input type="number" min="0" id="externalTea" value="0"></div>
          <div><label>送迎人数</label><input type="number" min="0" id="externalEventShuttle" value="0"></div>
          <div><label>移動手段</label><select id="externalEventTransport" data-external-transport="event"><option value="none">申告なし</option><option value="shuttle">送迎希望</option></select></div>
          <div class="shuttle-options" data-external-shuttle-box="event">
            <div><label>迎え</label><select id="externalEventOutbound"></select></div>
            <div><label>送り</label><select id="externalEventReturn"></select></div>
          </div>
        </div>
        <div class="row">
          <button type="submit">保存</button>
          <button type="button" class="secondary" id="externalReset">新規入力</button>
        </div>
      </form>
      <h2>他聖院 登録一覧</h2>
      <div id="externalList"></div>
    </section>
    <section id="denokaiPage" class="page wide">
      <h2>伝道会別一覧</h2>
      <div class="print-actions"><button class="secondary pdf-button" onclick="pdfSave(this)">PDF保存</button><button class="secondary pdf-button" onclick="printPage()">印刷</button></div>
      <div id="denokaiList" class="cards"></div>
    </section>
    <section id="allPage" class="page wide">
      <h2>全体一覧</h2>
      <div class="print-actions"><button class="secondary pdf-button" onclick="pdfSave(this)">PDF保存</button><button class="secondary pdf-button" onclick="printPage()">印刷</button></div>
      <div id="allList" class="cards"></div>
    </section>
    <section id="staffPage" class="page wide">
      <h2>スタッフ表</h2>
      <div class="staff-header-row">
        <div class="print-actions"><button class="secondary pdf-button" onclick="pdfSave(this)">PDF保存</button><button class="secondary pdf-button" onclick="printPage()">印刷</button></div>
        <div id="eventRolesHeader" class="event-roles"></div>
      </div>
      <div class="tabs" id="previewTabs"></div>
      <div id="preview"></div>
    </section>
    <section id="recruitmentPage" class="page wide">
      <h2>募集</h2>
      <form id="recruitmentForm">
        <label for="recruitmentDepartment">部署</label>
        <input id="recruitmentDepartment" maxlength="100" placeholder="例：儀式">
        <label for="recruitmentContent">内容</label>
        <textarea id="recruitmentContent" rows="3" maxlength="2000" placeholder="例：儀式員が3人足りません。" required></textarea>
        <div class="row" style="margin-top:8px"><button type="submit">募集を掲載</button></div>
      </form>
      <h3>募集一覧</h3>
      <div id="recruitmentList"></div>
    </section>
    <section id="ritualStaffPage" class="page wide">
      <h2>儀式スタッフ表</h2>
      <div class="print-actions"><button class="secondary pdf-button" onclick="pdfSave(this)">PDF保存</button><button class="secondary pdf-button" onclick="printPage()">印刷</button></div>
      <div class="tabs ritual-period-tabs" id="ritualPeriodTabs"></div>
      <div id="ritualStaffStandalone"></div>
    </section>
    <section id="nariStaffPage" class="page wide">
      <h2>鳴り護摩スタッフ表</h2>
      <div class="print-actions"><button class="secondary pdf-button" onclick="pdfSave(this)">PDF保存</button><button class="secondary pdf-button" onclick="printPage()">印刷</button></div>
      <div id="nariStaffStandalone"></div>
    </section>
    <section id="receptionPage" class="page wide">
      <h2>受付名簿</h2>
      <div class="print-actions"><button class="secondary pdf-button" onclick="pdfSave(this)">PDF保存</button><button class="secondary pdf-button" onclick="printPage()">印刷</button></div>
      <div id="receptionList"></div>
    </section>
    <section id="mealPage" class="page wide">
      <h2>食事一覧</h2>
      <div class="print-actions"><button class="secondary pdf-button" onclick="pdfSave(this)">PDF保存</button><button class="secondary pdf-button" onclick="printPage()">印刷</button></div>
      <div id="mealList"></div>
    </section>
    <section id="teaPage" class="page wide">
      <h2>仙丹茶一覧</h2>
      <div class="print-actions"><button class="secondary pdf-button" onclick="pdfSave(this)">PDF保存</button><button class="secondary pdf-button" onclick="printPage()">印刷</button></div>
      <div id="teaList"></div>
    </section>
    <section id="shuttlePage" class="page wide">
      <h2>送迎一覧</h2>
      <div class="print-actions"><button class="secondary pdf-button" onclick="pdfSave(this)">PDF保存</button><button class="secondary pdf-button" onclick="printPage()">印刷</button></div>
      <div id="shuttleList"></div>
    </section>
    <section id="aggregationPage" class="page wide">
      <h2>集計</h2>
      <div class="aggregation-toolbar">
        <div class="print-actions"><button class="secondary pdf-button" onclick="pdfSave(this)">PDF保存</button><button class="secondary pdf-button" onclick="printPage()">印刷</button></div>
        <label>入力する伝道会<select id="aggregationDenokai"></select></label>
        <button class="secondary" id="saveAggregation">集計を保存</button>
        <span class="muted" id="aggregationMode"></span>
      </div>
      <div id="aggregationList"></div>
    </section>
    <section id="arrangementPage" class="page wide">
      <h2>手配・届け出</h2>
      <div class="print-actions"><button class="secondary pdf-button" onclick="pdfSave(this)">PDF保存</button><button class="secondary pdf-button" onclick="printPage()">印刷</button></div>
      <div class="muted">注文、受取・引取、警察・消防への届け出を記録します。</div>
      <div id="arrangementList"></div>
    </section>
    <section id="parkingPage" class="page wide">
      <h2>駐車場</h2>
      <div class="print-actions"><button class="secondary pdf-button" onclick="pdfSave(this)">PDF保存</button><button class="secondary pdf-button" onclick="printPage()">印刷</button></div>
      <div class="muted">参加入力でドライバーを選択した人を、前日・当日別に表示します。</div>
      <div class="tabs parking-subtabs">
        <button class="tab active" data-parking-view="drivers">ドライバー一覧</button>
        <button class="tab" data-parking-view="assign">駐車場割り振り</button>
        <button class="tab" data-parking-view="groups">駐車場別名簿</button>
      </div>
      <div id="parkingDriversPanel" class="parking-panel active"><div id="parkingList"></div></div>
      <div id="parkingAssignPanel" class="parking-panel"><div id="parkingAssignList"></div></div>
      <div id="parkingGroupsPanel" class="parking-panel"><div id="parkingGroupList"></div></div>
    </section>
    <section id="miscPage" class="page wide">
      <h2>総務</h2>
      <div class="misc-toolbar">
        <div class="print-actions"><button class="secondary pdf-button" onclick="pdfSave(this)">PDF保存</button><button class="secondary pdf-button" onclick="printPage()">印刷</button></div>
      </div>
      <div class="muted">会議、通達、指揮系統、広報、スケジュール、会場準備などの総務業務を整理します。</div>
      <div class="tabs general-subtabs">
        <button class="tab active" data-general-view="tasks">業務一覧</button>
        <button class="tab" data-general-view="schedule">全体予定表</button>
        <button class="tab" data-general-view="timetable">タイムテーブル</button>
      </div>
      <div id="generalTasksPanel" class="general-panel active">
        <div class="general-print-title">第32回八大明王護摩供 総務 業務一覧</div>
        <div class="misc-toolbar"><button type="button" class="secondary" id="addMiscTask">＋業務追加</button></div>
        <div id="miscTaskList"></div>
      </div>
      <div id="generalSchedulePanel" class="general-panel">
        <div class="general-print-title">第32回八大明王護摩供 総務 全体予定表</div>
        <div class="misc-toolbar"><button type="button" class="secondary" id="addGeneralSchedule">＋予定追加</button></div>
        <div id="generalScheduleList"></div>
      </div>
      <div id="generalTimetablePanel" class="general-panel">
        <div class="general-print-title" id="generalTimetablePrintTitle">第32回八大明王護摩供 総務 前日タイムテーブル</div>
        <div class="tabs general-subtabs" id="generalTimetableTabs">
          <button class="tab active" data-general-time-day="前日">前日</button>
          <button class="tab" data-general-time-day="当日">当日</button>
        </div>
        <div class="misc-toolbar"><button type="button" class="secondary" id="addGeneralTimetable">＋時刻追加</button></div>
        <div id="generalTimetableList"></div>
      </div>
    </section>
    <section id="meetingPage" class="page wide">
      <h2>会議資料</h2>
      <div class="meeting-print-title">第32回八大明王護摩供 会議資料</div>
      <div class="meeting-toolbar">
        <div class="print-actions"><button class="secondary pdf-button" onclick="pdfSave(this)">PDF保存</button><button class="secondary pdf-button" onclick="printPage()">印刷</button></div>
        <label>入力する伝道会<select id="meetingDenokai"></select></label>
        <label>表示する会議<select id="meetingSelect"></select></label>
        <span class="muted">議題ごとに各伝道会の候補を入力します。</span>
      </div>
      <div class="meeting-admin">
        <div class="meeting-form">
          <div><label>会議日</label><select id="meetingDate"></select></div>
          <div><label>会議名</label><input id="meetingTitle" placeholder="例：第1回会議"></div>
          <button type="button" id="saveMeeting">会議情報を保存</button>
          <button type="button" class="secondary" id="addMeeting">新しい会議</button>
        </div>
      </div>
      <div class="meeting-topic-admin">
        <h3>議題設定</h3>
        <div class="meeting-topic-form">
          <div><label>順番</label><input type="number" min="1" id="meetingTopicOrder" placeholder="自動"></div>
          <div><label>議題</label><input id="meetingTopicTitle" placeholder="例：テーマ"></div>
          <div><label>説明</label><input id="meetingTopicDescription" placeholder="例：候補を入力"></div>
          <button type="button" id="addMeetingTopic">議題追加</button>
        </div>
        <div id="meetingTopicList"></div>
      </div>
      <h3>伝道会別回答</h3>
      <div id="meetingAnswerList"></div>
      <h3>決定事項</h3>
      <textarea id="meetingDecisions" class="meeting-decisions-input" rows="5" placeholder="会議で決まったことを入力"></textarea>
      <div class="meeting-print-decisions" id="meetingPrintDecisions"></div>
      <div class="meeting-attachments">
        <h3>添付資料</h3>
        <div id="meetingAttachmentDrop" class="reference-drop">
          <div>PDFをここにドラッグ、またはファイルを選択</div>
          <label>PDFファイル（1件1MB以下）<input type="file" id="meetingAttachmentFiles" accept=".pdf,application/pdf" multiple></label>
          <div id="meetingAttachmentPending" class="reference-files"></div>
          <button type="button" id="meetingAttachmentUpload">資料を登録</button>
          <div id="meetingAttachmentStatus" role="status"></div>
        </div>
        <div id="meetingAttachmentList"></div>
      </div>
    </section>
    <section id="reportPage" class="page wide">
      <h2>報告書用</h2>
      <div class="print-actions"><button class="secondary pdf-button" onclick="pdfSave(this)">PDF保存</button><button class="secondary pdf-button" onclick="printPage()">印刷</button></div>
      <div id="reportList"></div>
    </section>
    <section id="referencePage" class="page wide">
      <h2>参考資料</h2>
      <div class="muted">前年度までのPDF資料です。タイトルをクリックするとPDFが開きます。</div>
      <div id="referenceDrop" class="reference-drop">
        <div>PDFをここにドラッグ、またはファイルを選択</div>
        <label>PDFファイル（1件1MB以下）<input type="file" id="referenceFiles" accept=".pdf,application/pdf" multiple></label>
        <div class="reference-upload-fields"><label>第何回<input type="number" id="referenceEvent" min="1" max="999" value="31"></label><label>分類<input id="referenceCategory" placeholder="例：報告書"></label></div>
        <div id="referencePending" class="reference-files"></div>
        <button type="button" id="referenceUpload">資料を登録</button>
        <div id="referenceStatus" role="status"></div>
      </div>
      <div id="referenceList"></div>
    </section>
  </main>
  <script>
    let master, participants = [], editing = null;
    const entryDefaults = () => ({
      preparation: { participates:false, transport:"none" },
      previous_day: { participates:false, previous_lunch:"", previous_dinner:"", hotel_name:"", transport:"none" },
      event_day: { participates:false, event_breakfast:"", event_lunch_count:0, sendan_tea_count:0, transport:"none" },
      after: { participates:false, transport:"none" }
    });
    let entries = entryDefaults();
    let dayModes = { previous_day: "", event_day: "" };
    let requests = [];
    let externalCounts = {};
    let externalParticipation = [];
    let aggregationEntries = {};
    let arrangements = [];
    let arrangementDetails = [];
    let miscTasks = [];
    let generalSchedules = [];
    let generalTimetable = [];
    let departmentLeads = {};
    let nariAssignments = {};
    let staffAssignments = {};
    let ritualAssignments = {};
    let meetings = [];
    let activeMeetingId = 0;
    let meetingTopics = [];
    let meetingAnswers = {};
    const meetingSchedule = [
      "2026/12/06",
      "2027/01/10",
      "2027/02/07",
      "2027/03/07",
      "2027/04/04",
      "2027/05/02",
      "2027/05/09"
    ];
    let activeParkingView = localStorage.getItem("goma.activeParkingView") || "drivers";
    let parkingAssignments = JSON.parse(localStorage.getItem("goma.parkingAssignments") || "{}");
    const loaded = {
      participants: false,
      externalCounts: false,
      externalParticipation: false,
      aggregationEntries: false,
      arrangements: false,
      miscTasks: false,
      generalSchedules: false,
      generalTimetable: false,
      departmentLeads: false,
      nariAssignments: false,
      staffAssignments: false,
      ritualAssignments: false,
      meetingMaterials: false
    };
    let referenceDocuments = ${JSON.stringify(referenceDocuments)};
    let referenceFiles = [];

    const $ = (id) => document.getElementById(id);
    const pagePaths = {
      inputPage: "/entry",
      externalInputPage: "/external-entry",
      denokaiPage: "/denokai-list",
      allPage: "/all-denokai-list",
      staffPage: "/staff-list",
      recruitmentPage: "/recruitment",
      ritualStaffPage: "/ritual-staff-list",
      nariStaffPage: "/nari-goma-staff-list",
      receptionPage: "/reception-list",
      mealPage: "/meal-list",
      teaPage: "/tea-list",
      shuttlePage: "/shuttle-list",
      aggregationPage: "/aggregation",
      arrangementPage: "/arrangements",
      parkingPage: "/parking",
      miscPage: "/general-affairs",
      meetingPage: "/meeting-materials",
      reportPage: "/report",
      referencePage: "/references"
    };
    const pathPages = Object.fromEntries(Object.entries(pagePaths).map(([page, path]) => [path, page]));
    pathPages["/sendan-tea-list"] = "teaPage";
    const fullWidthPages = new Set([
      "denokaiPage",
      "allPage",
      "staffPage",
      "recruitmentPage",
      "ritualStaffPage",
      "nariStaffPage",
      "receptionPage",
      "mealPage",
      "teaPage",
      "shuttlePage",
      "aggregationPage",
      "arrangementPage",
      "parkingPage",
      "miscPage",
      "meetingPage",
      "reportPage",
      "referencePage"
    ]);
    const jp = { preparation:"事前", previous_day:"前日", event_day:"当日", after:"事後", none:"申告なし", driver:"ドライバー", passenger:"同乗", shuttle:"送迎希望", need:"要" };

    async function init() {
      master = await fetch("/api/master").then(r => r.json());
      $("denokai").innerHTML = master.denokai.map(d => '<option value="'+d.id+'">'+denokaiLabel(d.name)+'</option>').join("");
      $("denokai").addEventListener("change", renderParticipantLists);
      $("aggregationDenokai").innerHTML = master.denokai.map(d => '<option value="'+d.id+'">'+denokaiLabel(d.name)+'</option>').join("");
      $("aggregationDenokai").value = $("denokai").value;
      $("aggregationDenokai").addEventListener("change", renderAggregationList);
      $("saveAggregation").addEventListener("click", saveAggregation);
      $("meetingDenokai").innerHTML = master.denokai.map(d => '<option value="'+d.id+'">'+denokaiLabel(d.name)+'</option>').join("");
      $("meetingDenokai").value = $("denokai").value;
      $("meetingDenokai").addEventListener("change", renderMeetingMaterials);
      $("meetingSelect").addEventListener("change", async e => {
        activeMeetingId = Number(e.target.value || 0);
        localStorage.setItem("goma.activeMeetingId", String(activeMeetingId));
        await loadMeetingMaterials(activeMeetingId);
        renderMeetingMaterials();
      });
      $("saveMeeting").addEventListener("click", saveMeetingInfo);
      $("addMeeting").addEventListener("click", addMeeting);
      $("meetingDecisions").addEventListener("change", saveMeetingInfo);
      $("addMeetingTopic").addEventListener("click", addMeetingTopic);
      setupExternalMasterSelects();
      setupExternalShuttleSelects();
      bindExternalForm();
      renderPeriodForms();
      bindMainTabs();
      renderPreviewTabs();
      const savedPreview = activatePreviewTab(localStorage.getItem("goma.activePreviewPeriod") || "preparation");
      renderRitualPeriodTabs();
      bindParkingTabs();
      renderGeneralAffairsTabs();
      renderGeneralTimetableTabs();
      renderReferenceList();
      bindReferenceUpload();
      bindRecruitment();
      refreshRecruitmentBadge();
      window.addEventListener('focus', refreshRecruitmentBadge);
      setInterval(refreshRecruitmentBadge, 60000);
      bindMeetingAttachments();
      const pageFromPath = pathPages[window.location.pathname];
      showPage(pageFromPath || localStorage.getItem("goma.activePage") || "inputPage", false);
    }

    function printPage() {
      window.print();
    }

    function printableCellText(cell) {
      const printCell = cell.querySelector(".general-print-cell, .meeting-print-answer");
      if (printCell) return printCell.textContent.trim();
      const input = cell.querySelector("input, select, textarea");
      if (input) return input.value || input.options?.[input.selectedIndex]?.text || "";
      return cell.innerText.trim();
    }

    function pdfTablePayload(button) {
      const page = button?.closest(".page") || document.querySelector(".page.active");
      if (!page) return null;
      if (page.id === "meetingPage") return meetingPdfPayload();
      const activePanel = page.querySelector(".general-panel.active, .aggregation-panel.active, .parking-panel.active") || page;
      const title = activePanel.querySelector(".general-print-title")?.textContent.trim()
        || page.querySelector(".meeting-print-title")?.textContent.trim()
        || page.querySelector("h2")?.textContent.trim()
        || "第32回八大明王護摩供";
      const table = activePanel.querySelector("table") || page.querySelector("table");
      if (!table) return null;
      const headerCells = Array.from(table.querySelectorAll("thead tr:last-child th"))
        .filter(cell => !cell.classList.contains("actions") && !cell.classList.contains("narrow"));
      const columns = headerCells.map(cell => cell.innerText.trim()).filter(Boolean);
      const rows = Array.from(table.querySelectorAll("tbody tr")).map(row => {
        return Array.from(row.children)
          .filter(cell => !cell.classList.contains("actions") && !cell.classList.contains("narrow"))
          .flatMap(cell => {
            const text = printableCellText(cell);
            const span = Math.max(1, Number(cell.getAttribute("colspan") || 1));
            return [text].concat(Array(Math.max(0, span - 1)).fill(""));
          });
      }).filter(row => row.some(Boolean));
      return { title, filename: title + ".pdf", columns, rows };
    }

    function meetingPdfPayload() {
      const meeting = activeMeeting();
      const title = ["第32回八大明王護摩供", meetingLabel(meeting), "会議資料"].filter(Boolean).join(" ");
      const columns = ["伝道会"].concat(meetingTopics.map(topic => topic.title || "議題"));
      const rows = master.denokai.map(denokai => {
        const answers = meetingTopics.map(topic => meetingAnswerValue(topic.id, denokai.id));
        return [denokaiLabel(denokai.name)].concat(answers);
      });
      const decisions = $("meetingDecisions")?.value || meeting.decisions || "";
      if (decisions) rows.push(["決定事項", decisions].concat(Array(Math.max(0, columns.length - 2)).fill("")));
      return { title, filename: title + ".pdf", columns, rows };
    }

    function meetingAnswerValue(topicId, denokaiId) {
      const input = document.querySelector('[data-meeting-answer-topic="'+topicId+'"][data-meeting-answer-denokai="'+denokaiId+'"]');
      return input?.value || meetingAnswers[topicId + ":" + denokaiId] || "";
    }

    async function pdfSave(button) {
      const payload = pdfTablePayload(button);
      if (!payload || !payload.columns.length || !payload.rows.length) {
        alert("PDF保存できる表が見つかりませんでした");
        return;
      }
      button.disabled = true;
      try {
        const res = await fetch("/api/download-pdf", { method:"POST", headers:{ "content-type":"application/json" }, body: JSON.stringify(payload) });
        if (!res.ok) throw new Error((await res.json()).error || "PDFを作成できませんでした");
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = payload.filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
      } catch (error) {
        alert(error.message || "PDFを保存できませんでした");
      } finally {
        button.disabled = false;
      }
    }

    function confirmAction(message) {
      return new Promise(resolve => {
        const backdrop = document.createElement("div");
        backdrop.className = "confirm-backdrop";
        backdrop.innerHTML = '<div class="confirm-box" role="dialog" aria-modal="true"><p class="confirm-message">'+escapeText(message)+'</p><div class="confirm-actions"><button type="button" class="secondary" data-confirm-cancel>キャンセル</button><button type="button" class="danger" data-confirm-ok>削除</button></div></div>';
        const close = value => {
          backdrop.remove();
          resolve(value);
        };
        backdrop.addEventListener("click", e => {
          if (e.target === backdrop || e.target.closest("[data-confirm-cancel]")) close(false);
          if (e.target.closest("[data-confirm-ok]")) close(true);
        });
        document.body.appendChild(backdrop);
        backdrop.querySelector("[data-confirm-ok]")?.focus();
      });
    }

    async function loadExternalCounts() {
      const rows = await fetch("/api/external-counts").then(r => r.json());
      externalCounts = Object.fromEntries(rows.map(r => [r.item_key, r.count]));
      loaded.externalCounts = true;
    }

    async function loadExternalParticipation() {
      externalParticipation = await fetch("/api/external-participation").then(r => r.json());
      loaded.externalParticipation = true;
    }

    async function loadAggregationEntries() {
      const rows = await fetch("/api/aggregation-entries").then(r => r.json());
      aggregationEntries = Object.fromEntries(rows.map(r => [r.denokai_id + ":" + r.item_key, Number(r.value || 0)]));
      loaded.aggregationEntries = true;
    }

    async function loadArrangements() {
      const data = await fetch("/api/arrangements").then(r => r.json());
      arrangements = data.arrangements || [];
      arrangementDetails = data.details || [];
      loaded.arrangements = true;
    }

    async function loadMiscTasks() {
      miscTasks = await fetch("/api/general-affairs-tasks").then(r => r.json());
      loaded.miscTasks = true;
    }

    async function loadGeneralSchedules() {
      generalSchedules = await fetch("/api/general-affairs-schedules").then(r => r.json());
      loaded.generalSchedules = true;
    }

    async function loadGeneralTimetable() {
      generalTimetable = await fetch("/api/general-affairs-timetable").then(r => r.json());
      loaded.generalTimetable = true;
    }

    async function loadDepartmentLeads() {
      const rows = await fetch("/api/department-leads").then(r => r.json());
      departmentLeads = Object.fromEntries(rows.map(r => [r.period + ":" + r.department_key, r.leader_name || ""]));
      loaded.departmentLeads = true;
    }

    async function loadNariAssignments() {
      const rows = await fetch("/api/nari-assignments").then(r => r.json());
      nariAssignments = Object.fromEntries(rows.map(r => [r.period + ":" + r.altar + ":" + r.role, {
        participant_ids: Array.isArray(r.participant_ids) ? r.participant_ids.map(Number) : [],
        note: r.note || r.legacy_names || ""
      }]));
      loaded.nariAssignments = true;
    }

    async function loadStaffAssignments() {
      const rows = await fetch("/api/staff-assignments").then(r => r.json());
      staffAssignments = Object.fromEntries(rows.map(r => [r.period + ":" + r.department_key, { participant_ids: r.participant_ids || [], note: r.note || r.legacy_names || "" }]));
      loaded.staffAssignments = true;
    }

    async function loadRitualAssignments() {
      const rows = await fetch("/api/ritual-assignments").then(r => r.json());
      ritualAssignments = Object.fromEntries(rows.map(r => [r.period + ":" + r.role_key, r.names || ""]));
      loaded.ritualAssignments = true;
    }

    async function loadMeetingMaterials(meetingId = 0) {
      const data = await fetch("/api/meeting-materials" + (meetingId ? "?meeting_id=" + encodeURIComponent(meetingId) : "")).then(r => r.json());
      meetings = data.meetings || [];
      activeMeetingId = Number(data.active_meeting_id || meetings[0]?.id || 0);
      meetingTopics = data.topics || [];
      meetingAnswers = Object.fromEntries((data.answers || []).map(r => [r.topic_id + ":" + r.denokai_id, r.answer || ""]));
      loaded.meetingMaterials = true;
    }

    async function ensureParticipants() {
      if (!loaded.participants) {
        participants = await fetch("/api/participants").then(r => r.json());
        loaded.participants = true;
      }
    }

    async function ensureExternalParticipation() {
      if (!loaded.externalParticipation) await loadExternalParticipation();
    }

    async function ensureExternalCounts() {
      if (!loaded.externalCounts) await loadExternalCounts();
    }

    async function ensurePageData(pageId) {
      if (["inputPage", "denokaiPage", "allPage"].includes(pageId)) {
        await ensureParticipants();
        return;
      }
      if (pageId === "externalInputPage") {
        await ensureExternalParticipation();
        return;
      }
      if (pageId === "staffPage") {
        await Promise.all([ensureParticipants(), loaded.departmentLeads ? Promise.resolve() : loadDepartmentLeads(), loaded.staffAssignments ? Promise.resolve() : loadStaffAssignments()]);
        return;
      }
      if (pageId === "recruitmentPage") await loadRecruitment();
      if (pageId === "ritualStaffPage") {
        await Promise.all([ensureParticipants(), loaded.ritualAssignments ? Promise.resolve() : loadRitualAssignments()]);
        return;
      }
      if (pageId === "nariStaffPage") {
        await Promise.all([ensureParticipants(), loaded.nariAssignments ? Promise.resolve() : loadNariAssignments()]);
        return;
      }
      if (pageId === "receptionPage" || pageId === "shuttlePage" || pageId === "parkingPage") {
        await Promise.all([ensureParticipants(), ensureExternalParticipation()]);
        return;
      }
      if (pageId === "mealPage" || pageId === "teaPage") {
        await Promise.all([ensureParticipants(), ensureExternalParticipation(), ensureExternalCounts()]);
        return;
      }
      if (pageId === "aggregationPage") {
        await Promise.all([ensureExternalCounts(), loaded.aggregationEntries ? Promise.resolve() : loadAggregationEntries()]);
        return;
      }
      if (pageId === "arrangementPage") {
        if (!loaded.arrangements) await loadArrangements();
        return;
      }
      if (pageId === "miscPage") {
        await Promise.all([
          loaded.miscTasks ? Promise.resolve() : loadMiscTasks(),
          loaded.generalSchedules ? Promise.resolve() : loadGeneralSchedules(),
          loaded.generalTimetable ? Promise.resolve() : loadGeneralTimetable()
        ]);
        return;
      }
      if (pageId === "meetingPage") {
        if (!loaded.meetingMaterials) await loadMeetingMaterials();
        return;
      }
      if (pageId === "reportPage") {
        await ensureExternalCounts();
      }
    }

    function renderPage(pageId) {
      if (pageId === "inputPage" || pageId === "denokaiPage" || pageId === "allPage") renderParticipantLists();
      if (pageId === "externalInputPage") renderExternalList();
      if (pageId === "staffPage") {
        renderEventRolesHeader();
        renderPreview(activePreviewPeriod());
      }
      if (pageId === "ritualStaffPage") renderRitualStaffStandalone();
      if (pageId === "nariStaffPage") renderNariStaffStandalone();
      if (pageId === "receptionPage") renderReceptionList();
      if (pageId === "mealPage") renderMealList();
      if (pageId === "teaPage") renderTeaList();
      if (pageId === "shuttlePage") renderShuttleList();
      if (pageId === "parkingPage") renderParkingList();
      if (pageId === "aggregationPage") renderAggregationList();
      if (pageId === "arrangementPage") renderArrangementList();
      if (pageId === "miscPage") {
        renderMiscTaskList();
        renderGeneralScheduleList();
        renderGeneralTimetableList();
      }
      if (pageId === "meetingPage") renderMeetingMaterials();
      if (pageId === "reportPage") renderReportList();
      if (pageId === "referencePage") loadReferenceUploads();
    }

    function bindMainTabs() {
      document.querySelectorAll("#mainTabs .tab").forEach(tab => tab.addEventListener("click", e => {
        showPage(e.currentTarget.dataset.page);
      }));
      window.addEventListener("popstate", () => {
        showPage(pathPages[window.location.pathname] || "inputPage", false);
      });
    }

    function showPage(pageId, updateUrl = true) {
      if (!$(pageId)) pageId = "inputPage";
      localStorage.setItem("goma.activePage", pageId);
      document.body.classList.toggle("full-width", fullWidthPages.has(pageId));
      document.body.classList.toggle("arrangement-wide", pageId === "arrangementPage");
      document.querySelectorAll("#mainTabs .tab").forEach(t => t.classList.toggle("active", t.dataset.page === pageId));
      document.querySelectorAll(".page").forEach(p => p.classList.toggle("active", p.id === pageId));
      const path = pagePaths[pageId] || "/entry";
      if (updateUrl && window.location.pathname !== path) history.pushState({ pageId }, "", path);
      ensurePageData(pageId).then(() => renderPage(pageId)).catch(error => {
        console.error(error);
        const page = $(pageId);
        if (page) page.insertAdjacentHTML("beforeend", '<div class="muted">読み込みに失敗しました。再読み込みしてください。</div>');
      });
    }

    function renderPeriodForms() {
      $("periodForms").innerHTML = master.periods.map(p => {
        const cls = "period " + p.key;
        const needsParticipation = p.key === "previous_day" || p.key === "event_day";
        const periodLabel = '【'+p.label+'】';
        const title = needsParticipation
          ? '<div class="participation-title"><h3>'+periodLabel+'</h3><div class="row"><label class="participation-toggle">スタッフ <input type="checkbox" autocomplete="off" data-day-mode="'+p.key+'" value="staff"></label><label class="participation-toggle">参加のみ <input type="checkbox" autocomplete="off" data-day-mode="'+p.key+'" value="general"></label></div></div>'
          : '<h3>'+periodLabel+'</h3>';
        const bodyClass = needsParticipation ? ' class="disabled"' : '';
        return '<section class="'+cls+'">'+title+'<div id="body-'+p.key+'"'+bodyClass+'>'+periodFields(p.key)+'<div id="departments-'+p.key+'">'+departmentPicker(p.key)+'</div></div></section>';
      }).join("");
      syncDayModeUi();
      document.querySelectorAll("[data-day-mode]").forEach(el => el.addEventListener("change", e => {
        const period = e.target.dataset.dayMode;
        const mode = e.target.checked ? e.target.value : "";
        setDayMode(period, mode);
      }));
      bindInputs();
    }

    function periodFields(p) {
      if (p === "previous_day") return '<div class="grid"><div><label>昼食</label><select data-entry="'+p+'" data-field="previous_lunch"><option value="">選択</option><option value="need">要</option><option value="none">不要</option></select></div><div><label>夕食</label><select data-entry="'+p+'" data-field="previous_dinner"><option value="">選択</option><option value="need">要</option><option value="none">不要</option></select></div><div><label>宿泊ホテル名</label><input data-entry="'+p+'" data-field="hotel_name"></div>'+transportFields(p)+'</div>';
      if (p === "event_day") return '<div class="grid"><div><label>朝食</label><select data-entry="'+p+'" data-field="event_breakfast" id="eventBreakfast"><option value="">選択</option><option value="need">要</option><option value="none">不要</option></select></div><div><label>弁当 有料</label><input class="bento-count" type="number" min="0" inputmode="numeric" data-entry="'+p+'" data-field="event_lunch_count" placeholder="不要" onfocus="this.select()"></div><div><label>仙丹茶</label><input type="number" min="0" inputmode="numeric" data-entry="'+p+'" data-field="sendan_tea_count" value="0" onfocus="this.select()"></div>'+transportFields(p)+'</div>';
      return "";
    }

    function transportFields(p) {
      const outbound = p === "previous_day" ? ["7:40", "8:40", "10:00"] : ["7:30", "8:40", "10:00"];
      const returns = p === "previous_day" ? ["終了後"] : ["13:30", "14:00", "14:30", "終了後"];
      const opts = values => '<option value="不要">不要</option><option value="">時刻未定</option>'+values.map(v => '<option value="'+v+'">'+v+'</option>').join("");
      return '<div><label>移動手段</label><select data-entry="'+p+'" data-field="transport" data-transport="'+p+'"><option value="none">申告なし</option><option value="driver">ドライバー</option><option value="passenger">同乗</option><option value="shuttle">送迎希望</option></select></div><div class="shuttle-options" data-shuttle-box="'+p+'"><div><label>迎え</label><select data-entry="'+p+'" data-field="shuttle_outbound_time_label" data-shuttle="'+p+'">'+opts(outbound)+'</select></div><div><label>送り</label><select data-entry="'+p+'" data-field="shuttle_return_time_label" data-shuttle="'+p+'">'+opts(returns)+'</select></div></div>';
    }

    function departmentPicker(period) {
      const deps = master.departments
        .filter(d => d.period === period && d.special !== "participation_only")
        .sort((a,b) => departmentInputSort(period, a, b));
      return '<h3>部署</h3><div class="checkgrid">'+deps.map(deptControl).join("")+'</div>';
    }

    function departmentInputSort(period, a, b) {
      if (period === "previous_day" || period === "event_day") return a.order - b.order || groupOrder(a.group) - groupOrder(b.group);
      return groupOrder(a.group) - groupOrder(b.group) || a.order - b.order;
    }

    function setDayMode(period, mode) {
      dayModes[period] = mode;
      entries[period].participates = !!mode;
      if (mode !== "staff") {
        document.querySelectorAll('[data-dept][data-period="'+period+'"]').forEach(el => {
          el.checked = false;
          const sub = document.querySelector('[data-sub="'+CSS.escape(el.dataset.dept)+'"]');
          if (sub) sub.style.display = "none";
          const note = document.querySelector('[data-note="'+CSS.escape(el.dataset.dept)+'"]');
          if (note) note.disabled = true;
        });
      }
      if (period === "event_day" && mode === "general") {
        entries.event_day.event_breakfast = "";
      }
      syncDayModeUi();
    }

    function syncDayModeUi() {
      ["previous_day", "event_day"].forEach(period => {
        const mode = dayModes[period];
        document.querySelectorAll('[data-day-mode="'+period+'"]').forEach(el => {
          el.checked = el.value === mode;
        });
        const body = $("body-"+period);
        const depts = $("departments-"+period);
        if (body) body.classList.toggle("disabled", !mode);
        if (depts) depts.classList.toggle("disabled", mode !== "staff");
      });
      const breakfast = $("eventBreakfast");
      if (breakfast) {
        breakfast.disabled = dayModes.event_day === "general";
        if (breakfast.disabled) breakfast.value = "";
      }
    }

    function groupOrder(group) {
      const index = master.groups.findIndex(g => g.key === group);
      return index < 0 ? 99 : index;
    }

    function departmentLabelForKey(key) {
      const text = String(key || "");
      return master.departments.find(d => d.key === text)?.label || text.split(":").pop() || text;
    }

    function departmentKeyFor(period, label) {
      return period + ":" + label;
    }

    function isDepartmentKeyForLabel(key, label) {
      return String(key || "").endsWith(":" + label);
    }

    function isParticipationOnlyRequest(request) {
      return isDepartmentKeyForLabel(request.department_key, "参加のみ");
    }

    function isNariRequest(request) {
      return isDepartmentKeyForLabel(request.department_key, "鳴り護摩");
    }

    function isUndecidedRequest(request) {
      return isDepartmentKeyForLabel(request.department_key, "未定");
    }

    function deptControl(d) {
      const sub = d.options ? '<div class="subopts" data-sub="'+d.key+'" style="display:none">'+subOptions(d, "option1", d.optionLabel, d.options)+(d.option2s ? subOptions(d, "option2", d.option2Label, d.option2s) : "")+'</div>' : "";
      if (d.label === "その他") {
        return '<label class="check other-check"><input type="checkbox" data-dept="'+d.key+'" data-period="'+d.period+'"> '+escapeText(d.label)+'（<input class="other-note" data-note="'+d.key+'" placeholder="記入欄" disabled>）</label>';
      }
      if (d.label === "出店") {
        return '<label class="check other-check"><input type="checkbox" data-dept="'+d.key+'" data-period="'+d.period+'"> 出店（<input class="other-note" data-note="'+d.key+'" placeholder="内容を入力" disabled>）</label>'+sub;
      }
      const check = '<label class="check"><input type="checkbox" data-dept="'+d.key+'" data-period="'+d.period+'"> <span class="dept-label-text">'+departmentCheckLabel(d.label)+'</span></label>';
      return sub ? '<div class="dept-option-block">'+check+sub+'</div>' : check;
    }

    function departmentCheckLabel(label) {
      const text = String(label || "");
      if (text === "聖明王院TEL・FAX対応（前日・当日）") {
        return '<span class="dept-label-main">聖明王院TEL・FAX</span><span class="dept-label-note">対応(前日・当日)</span>';
      }
      const match = text.match(/^(.+?)（([^）]+)）$/);
      if (!match) return escapeText(text);
      return '<span class="dept-label-main">'+escapeText(match[1])+'</span><span class="dept-label-note">('+escapeText(match[2])+')</span>';
    }

    function subOptions(d, field, label, opts) {
      const type = d[field === "option1" ? "optionRule" : "option2Rule"] === "multi" ? "checkbox" : "radio";
      const name = d.key + ":" + field;
      return '<div><div class="muted">'+label+'</div><div class="row">'+opts.map(o => '<label><input type="'+type+'" name="'+name+'" data-opt="'+d.key+'" data-field="'+field+'" value="'+o+'"> '+o+'</label>').join("")+'</div></div>';
    }

    function bindInputs() {
      document.querySelectorAll("[data-entry]").forEach(el => el.addEventListener("input", e => {
        entries[e.target.dataset.entry][e.target.dataset.field] = e.target.type === "number" ? Number(e.target.value || 0) : e.target.value;
        if (e.target.dataset.transport) syncShuttleFields(e.target.dataset.transport);
      }));
      document.querySelectorAll("[data-dept]").forEach(el => el.addEventListener("change", e => {
        const key = e.target.dataset.dept, period = e.target.dataset.period;
        const dept = master.departments.find(d => d.key === key);
        if (e.target.checked && dept.special) {
          document.querySelectorAll('[data-dept][data-period="'+period+'"]').forEach(other => { if (other !== e.target) other.checked = false; });
        } else if (e.target.checked) {
          master.departments.filter(d => d.period === period && d.special).forEach(d => {
            const special = document.querySelector('[data-dept="'+CSS.escape(d.key)+'"]');
            if (special) special.checked = false;
          });
        }
        const sub = document.querySelector('[data-sub="'+CSS.escape(key)+'"]');
        if (sub) sub.style.display = e.target.checked ? "block" : "none";
        const note = document.querySelector('[data-note="'+CSS.escape(key)+'"]');
        if (note) note.disabled = !e.target.checked;
      }));
      document.querySelectorAll("[data-opt]").forEach(el => el.addEventListener("change", e => {
        syncNariRoleOptions(e.target.dataset.opt || "");
      }));
      syncEntryValues();
      master.periods.forEach(p => syncShuttleFields(p.key));
      syncDayModeUi();
      document.querySelectorAll('[data-opt$="鳴り護摩"]').forEach(el => syncNariRoleOptions(el.dataset.opt || ""));
    }

    function syncNariRoleOptions(key) {
      if (!key.endsWith(":鳴り護摩")) return;
      syncExclusiveAny(key, "option2");
      const saishu = document.querySelector('[data-opt="'+CSS.escape(key)+'"][data-field="option2"][value="斎主"]');
      const helper = document.querySelector('[data-opt="'+CSS.escape(key)+'"][data-field="option2"][value="補佐"]');
      if (!saishu || !helper) return;
      const selected = Array.from(document.querySelectorAll('[data-opt="'+CSS.escape(key)+'"][data-field="option2"]:checked')).map(el => el.value);
      if (!selected.includes("どれでも可")) {
        helper.disabled = selected.includes("斎主");
        saishu.disabled = selected.includes("補佐");
      }
    }

    function syncExclusiveAny(key, field) {
      const anyBox = document.querySelector('[data-opt="'+CSS.escape(key)+'"][data-field="'+field+'"][value="どれでも可"]');
      const boxes = Array.from(document.querySelectorAll('[data-opt="'+CSS.escape(key)+'"][data-field="'+field+'"]'));
      if (!anyBox) return;
      const isRadio = anyBox.type === "radio";
      if (isRadio) return;
      const specificSelected = boxes.some(el => el !== anyBox && el.checked);
      boxes.forEach(el => {
        if (el === anyBox) {
          el.disabled = specificSelected;
        } else {
          el.disabled = anyBox.checked;
        }
      });
    }

    function syncEntryValues() {
      document.querySelectorAll("[data-entry]").forEach(el => {
        const value = entries[el.dataset.entry]?.[el.dataset.field];
        if (el.dataset.field === "event_lunch_count" && Number(value || 0) === 0) {
          el.value = "";
          return;
        }
        if (value !== undefined && value !== null) el.value = value;
      });
    }

    function syncShuttleFields(period) {
      const enabled = entries[period]?.transport === "shuttle";
      document.querySelectorAll('[data-shuttle-box="'+period+'"]').forEach(el => {
        el.style.display = enabled ? "grid" : "none";
      });
      document.querySelectorAll('[data-shuttle="'+period+'"]').forEach(el => {
        el.disabled = !enabled;
        if (!enabled) el.value = "";
      });
      if (!enabled && entries[period]) {
        entries[period].shuttle_outbound_time_label = "";
        entries[period].shuttle_return_time_label = "";
      }
    }

    function collectRequests() {
      const selected = Array.from(document.querySelectorAll("[data-dept]:checked")).map(el => {
        const key = el.dataset.dept;
        const period = el.dataset.period;
        const option1 = Array.from(document.querySelectorAll('[data-opt="'+CSS.escape(key)+'"][data-field="option1"]:checked')).map(o => o.value).join(" / ");
        const option2 = Array.from(document.querySelectorAll('[data-opt="'+CSS.escape(key)+'"][data-field="option2"]:checked')).map(o => o.value).join(" / ");
        const note = document.querySelector('[data-note="'+CSS.escape(key)+'"]')?.value || "";
        return { period, department_key:key, option1, option2, note };
      });
      ["previous_day", "event_day"].forEach(period => {
        if (dayModes[period] === "general") selected.push({ period, department_key: departmentKeyFor(period, "参加のみ"), option1: "", option2: "" });
      });
      return selected;
    }

    function validate() {
      if (!$("name").value.trim()) return "氏名を入力してください";
      const reqs = collectRequests();
      entries.preparation.participates = true;
      entries.after.participates = true;
      if (entries.previous_day.participates) {
        if (!entries.previous_day.previous_lunch) return "前日昼食を選択してください";
        if (!entries.previous_day.previous_dinner) return "前日夕食を選択してください";
        if (dayModes.previous_day === "staff" && !reqs.some(r => r.period === "previous_day" && !isParticipationOnlyRequest(r))) return "前日部署を選択してください";
      }
      if (entries.event_day.participates) {
        if (dayModes.event_day === "staff" && !entries.event_day.event_breakfast) return "当日朝食を選択してください";
        if (dayModes.event_day === "staff" && !reqs.some(r => r.period === "event_day" && !isParticipationOnlyRequest(r))) return "当日部署を選択してください";
      }
      return "";
    }

    $("form").addEventListener("submit", async e => {
      e.preventDefault();
      const error = validate();
      if (error) return alert(error);
      const body = { id: $("participantId").value || undefined, name: $("name").value, denokai_id: $("denokai").value, executive_committee: $("executiveCommittee").checked, entries, requests: collectRequests() };
      const res = await fetch("/api/participants", { method:"POST", headers:{ "content-type":"application/json" }, body: JSON.stringify(body) });
      if (!res.ok) return alert((await res.json()).error || "保存できませんでした");
      resetForm();
      await loadList();
      alert("登録しました");
    });

    $("reset").addEventListener("click", resetForm);

    function resetForm() {
      $("participantId").value = "";
      $("name").value = "";
      $("executiveCommittee").checked = false;
      entries = entryDefaults();
      dayModes = { previous_day: "", event_day: "" };
      renderPeriodForms();
    }

    function bindExternalForm() {
      document.querySelectorAll("[data-external-transport]").forEach(el => el.addEventListener("change", e => syncExternalShuttleFields(e.target.dataset.externalTransport)));
      $("externalForm").addEventListener("submit", async e => {
        e.preventDefault();
        const body = externalFormBody();
        const res = await fetch("/api/external-participation", { method:"POST", headers:{ "content-type":"application/json" }, body: JSON.stringify(body) });
        if (!res.ok) return alert((await res.json()).error || "保存できませんでした");
        resetExternalForm();
        await loadExternalParticipation();
        renderPage(activePageId());
        alert("登録しました");
      });
      $("externalReset").addEventListener("click", resetExternalForm);
    }

    function setupExternalMasterSelects() {
      $("externalSeiin").innerHTML = '<option value="">選択</option>'+master.externalSeiinGroups.map(g => '<option value="'+g.name+'">'+g.name+'</option>').join("");
      $("externalSeiin").addEventListener("change", () => populateExternalDenokai());
      populateExternalDenokai();
    }

    function populateExternalDenokai(selected = "") {
      const group = master.externalSeiinGroups.find(g => g.name === $("externalSeiin").value);
      const values = group?.denokai || [];
      $("externalDenokai").innerHTML = '<option value="">選択</option>'+values.map(name => '<option value="'+escapeAttr(name)+'">'+escapeText(compactExternalDenokaiName(name))+'</option>').join("");
      if (selected && values.includes(selected)) $("externalDenokai").value = selected;
    }

    function shuttleTimeOptions(values) {
      return '<option value="不要">不要</option><option value="">時刻未定</option>'+values.map(v => '<option value="'+v+'">'+v+'</option>').join("");
    }

    function setupExternalShuttleSelects() {
      $("externalPrevOutbound").innerHTML = shuttleTimeOptions(["7:40", "8:40", "10:00"]);
      $("externalPrevReturn").innerHTML = shuttleTimeOptions(["終了後"]);
      $("externalEventOutbound").innerHTML = shuttleTimeOptions(["7:30", "8:40", "10:00"]);
      $("externalEventReturn").innerHTML = shuttleTimeOptions(["13:30", "14:00", "14:30", "終了後"]);
      syncExternalShuttleFields("previous");
      syncExternalShuttleFields("event");
    }

    function syncExternalShuttleFields(period) {
      const enabled = $(period === "previous" ? "externalPrevTransport" : "externalEventTransport").value === "shuttle";
      document.querySelectorAll('[data-external-shuttle-box="'+period+'"]').forEach(el => {
        el.style.display = enabled ? "grid" : "none";
      });
      if (!enabled) {
        if (period === "previous") {
          $("externalPrevOutbound").value = "";
          $("externalPrevReturn").value = "";
        } else {
          $("externalEventOutbound").value = "";
          $("externalEventReturn").value = "";
        }
      }
    }

    function externalFormBody() {
      return {
        id: $("externalId").value || undefined,
        seiin_name: $("externalSeiin").value,
        denokai_name: $("externalDenokai").value,
        previous_participants: $("externalPrevParticipants").value,
        previous_breakfast: 0,
        previous_lunch: $("externalPrevLunch").value,
        previous_dinner: $("externalPrevDinner").value,
        previous_shuttle: $("externalPrevShuttle").value,
        previous_transport: $("externalPrevTransport").value,
        previous_outbound_time_label: $("externalPrevOutbound").value,
        previous_return_time_label: $("externalPrevReturn").value,
        event_participants: $("externalEventParticipants").value,
        event_breakfast: $("externalEventBreakfast").value,
        event_lunch_count: $("externalEventLunch").value,
        sendan_tea_count: $("externalTea").value,
        event_shuttle: $("externalEventShuttle").value,
        event_transport: $("externalEventTransport").value,
        event_outbound_time_label: $("externalEventOutbound").value,
        event_return_time_label: $("externalEventReturn").value
      };
    }

    function resetExternalForm() {
      ["externalId", "externalSeiin", "externalDenokai"].forEach(id => $(id).value = "");
      ["externalPrevParticipants", "externalPrevLunch", "externalPrevDinner", "externalPrevShuttle", "externalEventParticipants", "externalEventBreakfast", "externalEventLunch", "externalTea", "externalEventShuttle"].forEach(id => $(id).value = 0);
      $("externalPrevTransport").value = "none";
      $("externalEventTransport").value = "none";
      setupExternalShuttleSelects();
      populateExternalDenokai();
    }

    async function loadList() {
      participants = await fetch("/api/participants").then(r => r.json());
      loaded.participants = true;
      if (loaded.externalParticipation) await loadExternalParticipation();
      renderPage(activePageId());
    }

    function activePageId() {
      return document.querySelector(".page.active")?.id || localStorage.getItem("goma.activePage") || "inputPage";
    }

    function participantCard(p) {
      return '<div class="card"><b>'+escapeText(p.name)+'</b> <span class="muted">'+participantDenokaiLabel(p.denokai_name)+'</span><div class="muted">'+summary(p)+'</div><div class="row"><button class="secondary" onclick="editParticipant('+p.id+')">編集</button><button class="danger" onclick="deleteParticipant('+p.id+')">削除</button></div></div>';
    }

    function renderParticipantLists() {
      const currentDenokai = master.denokai.find(d => String(d.id) === String($("denokai").value))?.name || master.denokai[0]?.name;
      $("inputSideList").innerHTML = participantTable(participants.filter(p => p.denokai_name === currentDenokai), true, true, false);
      $("allList").innerHTML = denokaiSummaryTable();
      $("denokaiList").innerHTML = master.denokai.map(d => {
        const rows = participants.filter(p => p.denokai_name === d.name);
        return rows.length ? '<div class="denokai-section"><h3>'+denokaiLabel(d.name)+'</h3>'+participantTable(rows, true, false, false)+'</div>' : "";
      }).join("") || '<div class="muted">まだ登録がありません。</div>';
    }

    function renderExternalList() {
      if (!$("externalList")) return;
      if (!externalParticipation.length) {
        $("externalList").innerHTML = '<div class="muted">まだ登録がありません。</div>';
        return;
      }
      const rows = externalParticipation.map(r => {
        return '<tr><td><b>'+escapeText(r.seiin_name)+'</b><div class="muted">'+externalDenokaiShortLabel(r.denokai_name)+'</div></td><td>'+Number(r.previous_participants || 0)+'</td><td>'+Number(r.previous_lunch || 0)+'</td><td>'+Number(r.previous_dinner || 0)+'</td><td>'+externalShuttleSummary(r, "previous")+'</td><td>'+Number(r.event_participants || 0)+'</td><td>'+Number(r.event_breakfast || 0)+'</td><td>'+Number(r.event_lunch_count || 0)+'</td><td>'+Number(r.sendan_tea_count || 0)+'</td><td>'+externalShuttleSummary(r, "event")+'</td><td class="actions"><button class="secondary" onclick="editExternalParticipation('+r.id+')">編集</button> <button class="danger" onclick="deleteExternalParticipation('+r.id+')">削除</button></td></tr>';
      }).join("");
      $("externalList").innerHTML = '<div class="table-wrap"><table><thead><tr><th>聖院・伝道会</th><th>前日参加</th><th>前日昼</th><th>前日夕</th><th>前日送迎</th><th>当日参加</th><th>当日朝</th><th>弁当</th><th>仙丹茶</th><th>当日送迎</th><th class="medium">操作</th></tr></thead><tbody>'+rows+'</tbody></table></div>';
    }

    window.editExternalParticipation = (id) => {
      showPage("externalInputPage");
      const r = externalParticipation.find(x => Number(x.id) === Number(id));
      if (!r) return;
      $("externalId").value = r.id;
      $("externalSeiin").value = r.seiin_name || "";
      populateExternalDenokai(r.denokai_name || "");
      $("externalPrevParticipants").value = Number(r.previous_participants || 0);
      $("externalPrevLunch").value = Number(r.previous_lunch || 0);
      $("externalPrevDinner").value = Number(r.previous_dinner || 0);
      $("externalPrevShuttle").value = Number(r.previous_shuttle || 0);
      $("externalPrevTransport").value = r.previous_transport || "none";
      $("externalPrevOutbound").value = r.previous_outbound_time_label || "";
      $("externalPrevReturn").value = r.previous_return_time_label || "";
      $("externalEventParticipants").value = Number(r.event_participants || 0);
      $("externalEventBreakfast").value = Number(r.event_breakfast || 0);
      $("externalEventLunch").value = Number(r.event_lunch_count || 0);
      $("externalTea").value = Number(r.sendan_tea_count || 0);
      $("externalEventShuttle").value = Number(r.event_shuttle || 0);
      $("externalEventTransport").value = r.event_transport || "none";
      $("externalEventOutbound").value = r.event_outbound_time_label || "";
      $("externalEventReturn").value = r.event_return_time_label || "";
      syncExternalShuttleFields("previous");
      syncExternalShuttleFields("event");
      window.scrollTo({ top:0, behavior:"smooth" });
    };

    function externalShuttleSummary(r, period) {
      const count = Number(r[period === "previous" ? "previous_shuttle" : "event_shuttle"] || 0);
      const transport = r[period === "previous" ? "previous_transport" : "event_transport"];
      const outbound = r[period === "previous" ? "previous_outbound_time_label" : "event_outbound_time_label"] || "";
      const ret = r[period === "previous" ? "previous_return_time_label" : "event_return_time_label"] || "";
      if (transport !== "shuttle" || !count) return count;
      return count+'名<br><span class="muted">迎え:'+(outbound || "時刻未定")+' / 送り:'+(ret || "時刻未定")+'</span>';
    }

    window.deleteExternalParticipation = async (id) => {
      if (!await confirmAction("削除しますか？")) return;
      await fetch("/api/external-participation/"+id, { method:"DELETE" });
      await loadExternalParticipation();
      renderExternalList();
      renderMealList();
      renderTeaList();
        renderShuttleList();
        renderParkingList();
        renderReceptionList();
      renderParticipantLists();
    };

    function participantTable(rows, actions, compact = false, showDenokai = true) {
      if (!rows.length) return '<div class="muted">まだ登録がありません。</div>';
      if (compact) {
        return '<div class="table-wrap side-table"><table><thead><tr><th>氏名</th><th>前日</th><th>当日</th><th class="actions">操作</th></tr></thead><tbody>'+rows.map(p => {
      const nameCell = '<b>'+escapeText(p.name)+'</b>'+(showDenokai ? '<div class="muted">'+participantDenokaiLabel(p.denokai_name)+'</div>' : '');
          return '<tr><td>'+nameCell+(p.executive_committee ? '<div class="muted">実行委員</div>' : '')+'</td><td>'+deptSummary(p, "previous_day")+'</td><td>'+deptSummary(p, "event_day")+'</td><td class="actions"><button class="secondary" onclick="editParticipant('+p.id+')">編集</button> <button class="danger" onclick="deleteParticipant('+p.id+')">削除</button></td></tr>';
        }).join("")+'</tbody></table></div>';
      }
      return '<div class="table-wrap"><table><thead><tr><th class="medium">氏名</th><th class="medium">事前</th><th class="widecol">前日</th><th class="widecol">当日</th><th class="medium">事後</th><th class="widecol">食事・数量</th><th class="medium">移動</th>'+(actions ? '<th class="medium">操作</th>' : '')+'</tr></thead><tbody>'+rows.map(p => {
        const nameCell = '<b>'+escapeText(p.name)+'</b>'+(showDenokai ? '<div class="muted">'+participantDenokaiLabel(p.denokai_name)+'</div>' : '');
        return '<tr><td>'+nameCell+(p.executive_committee ? '<div class="muted">実行委員</div>' : '')+'</td><td>'+deptSummary(p, "preparation")+'</td><td>'+deptSummary(p, "previous_day")+'</td><td>'+deptSummary(p, "event_day")+'</td><td>'+deptSummary(p, "after")+'</td><td>'+mealSummary(p)+'</td><td>'+transportSummary(p)+'</td>'+(actions ? '<td class="actions"><button class="secondary" onclick="editParticipant('+p.id+')">編集</button> <button class="danger" onclick="deleteParticipant('+p.id+')">削除</button></td>' : '')+'</tr>';
      }).join("")+'</tbody></table></div>';
    }

    function denokaiSummaryTable() {
      const previousTotals = { people:0, staff:0, general:0, lunch:0, dinner:0, shuttle:0, driver:0 };
      const previousRows = master.denokai.map(d => {
        const people = participants.filter(p => p.denokai_name === d.name);
        const previousPeople = people.filter(p => entryOf(p, "previous_day").participates);
        const previousStaff = previousPeople.filter(p => !p.requests.some(r => r.period === "previous_day" && isParticipationOnlyRequest(r))).length;
        const previousGeneral = previousPeople.length - previousStaff;
        const prevLunch = people.filter(p => entryOf(p, "previous_day").participates && entryOf(p, "previous_day").previous_lunch === "need").length;
        const prevDinner = people.filter(p => entryOf(p, "previous_day").participates && entryOf(p, "previous_day").previous_dinner === "need").length;
        const previousShuttle = people.filter(p => entryOf(p, "previous_day").participates && entryOf(p, "previous_day").transport === "shuttle").length;
        const previousDriver = people.filter(p => entryOf(p, "previous_day").participates && entryOf(p, "previous_day").transport === "driver").length;
        previousTotals.people += previousPeople.length;
        previousTotals.staff += previousStaff;
        previousTotals.general += previousGeneral;
        previousTotals.lunch += prevLunch;
        previousTotals.dinner += prevDinner;
        previousTotals.shuttle += previousShuttle;
        previousTotals.driver += previousDriver;
        return '<tr><td><b>'+denokaiLabel(d.name)+'</b></td><td>'+previousPeople.length+'</td><td>'+previousStaff+'</td><td>'+previousGeneral+'</td><td>'+prevLunch+'</td><td>'+prevDinner+'</td><td>'+previousShuttle+'</td><td>'+previousDriver+'</td></tr>';
      }).join("");
      let previousExternalShown = 0;
      const previousExternalRows = externalParticipation.map(row => {
        const people = Number(row.previous_participants || 0);
        const lunch = Number(row.previous_lunch || 0);
        const dinner = Number(row.previous_dinner || 0);
        const shuttle = row.previous_transport === "shuttle" ? Number(row.previous_shuttle || 0) : 0;
        if (people + lunch + dinner + shuttle === 0) return "";
        previousTotals.people += people;
        previousTotals.general += people;
        previousTotals.lunch += lunch;
        previousTotals.dinner += dinner;
        previousTotals.shuttle += shuttle;
        previousExternalShown += 1;
        return '<tr class="external-summary-row '+(previousExternalShown === 1 ? 'external-summary-first' : '')+'"><td><b>'+externalDenokaiShortLabel(row.denokai_name)+'</b></td><td>'+people+'</td><td>0</td><td>'+people+'</td><td>'+lunch+'</td><td>'+dinner+'</td><td>'+shuttle+'</td><td>0</td></tr>';
      }).join("");
      const eventTotals = { people:0, staff:0, general:0, breakfast:0, lunch:0, tea:0, shuttle:0, driver:0 };
      const eventRows = master.denokai.map(d => {
        const people = participants.filter(p => p.denokai_name === d.name);
        const eventPeople = people.filter(p => entryOf(p, "event_day").participates);
        const eventStaff = eventPeople.filter(p => !p.requests.some(r => r.period === "event_day" && isParticipationOnlyRequest(r))).length;
        const eventGeneral = eventPeople.length - eventStaff;
        const breakfast = people.filter(p => entryOf(p, "event_day").participates && entryOf(p, "event_day").event_breakfast === "need").length;
        const lunch = people.reduce((sum, p) => sum + Number(entryOf(p, "event_day").event_lunch_count || 0), 0);
        const tea = people.reduce((sum, p) => sum + Number(entryOf(p, "event_day").sendan_tea_count || 0), 0);
        const eventShuttle = people.filter(p => entryOf(p, "event_day").participates && entryOf(p, "event_day").transport === "shuttle").length;
        const eventDriver = people.filter(p => entryOf(p, "event_day").participates && entryOf(p, "event_day").transport === "driver").length;
        eventTotals.people += eventPeople.length;
        eventTotals.staff += eventStaff;
        eventTotals.general += eventGeneral;
        eventTotals.breakfast += breakfast;
        eventTotals.lunch += lunch;
        eventTotals.tea += tea;
        eventTotals.shuttle += eventShuttle;
        eventTotals.driver += eventDriver;
        return '<tr><td><b>'+denokaiLabel(d.name)+'</b></td><td>'+eventPeople.length+'</td><td>'+eventStaff+'</td><td>'+eventGeneral+'</td><td>'+breakfast+'</td><td>'+lunch+'</td><td>'+tea+'</td><td>'+eventShuttle+'</td><td>'+eventDriver+'</td></tr>';
      }).join("");
      let eventExternalShown = 0;
      const eventExternalRows = externalParticipation.map(row => {
        const people = Number(row.event_participants || 0);
        const breakfast = Number(row.event_breakfast || 0);
        const lunch = Number(row.event_lunch_count || 0);
        const tea = Number(row.sendan_tea_count || 0);
        const shuttle = row.event_transport === "shuttle" ? Number(row.event_shuttle || 0) : 0;
        if (people + breakfast + lunch + tea + shuttle === 0) return "";
        eventTotals.people += people;
        eventTotals.general += people;
        eventTotals.breakfast += breakfast;
        eventTotals.lunch += lunch;
        eventTotals.tea += tea;
        eventTotals.shuttle += shuttle;
        eventExternalShown += 1;
        return '<tr class="external-summary-row '+(eventExternalShown === 1 ? 'external-summary-first' : '')+'"><td><b>'+externalDenokaiShortLabel(row.denokai_name)+'</b></td><td>'+people+'</td><td>0</td><td>'+people+'</td><td>'+breakfast+'</td><td>'+lunch+'</td><td>'+tea+'</td><td>'+shuttle+'</td><td>0</td></tr>';
      }).join("");
      const previousTotalRow = '<tr><th>合計</th><th>'+previousTotals.people+'</th><th>'+previousTotals.staff+'</th><th>'+previousTotals.general+'</th><th>'+previousTotals.lunch+'</th><th>'+previousTotals.dinner+'</th><th>'+previousTotals.shuttle+'</th><th>'+previousTotals.driver+'</th></tr>';
      const eventTotalRow = '<tr><th>合計</th><th>'+eventTotals.people+'</th><th>'+eventTotals.staff+'</th><th>'+eventTotals.general+'</th><th>'+eventTotals.breakfast+'</th><th>'+eventTotals.lunch+'</th><th>'+eventTotals.tea+'</th><th>'+eventTotals.shuttle+'</th><th>'+eventTotals.driver+'</th></tr>';
      const previousExternalBlock = previousExternalRows ? '<tr class="external-heading"><th colspan="8">他聖院</th></tr>'+previousExternalRows : "";
      const eventExternalBlock = eventExternalRows ? '<tr class="external-heading"><th colspan="9">他聖院</th></tr>'+eventExternalRows : "";
      const previousTable = '<h3>前日集計</h3><div class="table-wrap"><table class="summary-count-table"><thead><tr><th>伝道会</th><th>人数</th><th>スタッフ</th><th>一般</th><th>昼食</th><th>夕食</th><th>送迎希望</th><th>車の台数</th></tr></thead><tbody>'+previousRows+previousExternalBlock+previousTotalRow+'</tbody></table></div>';
      const eventTable = '<h3>当日集計</h3><div class="table-wrap"><table class="summary-count-table"><thead><tr><th>伝道会</th><th>人数</th><th>スタッフ</th><th>一般</th><th>朝食</th><th>弁当</th><th>仙丹茶</th><th>送迎希望</th><th>車の台数</th></tr></thead><tbody>'+eventRows+eventExternalBlock+eventTotalRow+'</tbody></table></div>';
      return previousTable + eventTable;
    }

    function deptSummary(p, period) {
      const reqs = p.requests.filter(r => r.period === period);
      if (!reqs.length) return "";
      return reqs.map(r => {
        const label = departmentLabelForKey(r.department_key);
        return escapeText(label) + (r.option1 ? '：'+escapeText(r.option1) : '') + (r.option2 ? ' / '+escapeText(r.option2) : '') + (r.note ? '：'+escapeText(r.note) : '');
      }).join("<br>");
    }

    function mealSummary(p) {
      const prev = entryOf(p, "previous_day");
      const day = entryOf(p, "event_day");
      const rows = [];
      if (prev.participates) rows.push('前日 昼:'+mealLabel(prev.previous_lunch)+' 夕:'+mealLabel(prev.previous_dinner));
      if (day.participates) rows.push('当日 朝:'+mealLabel(day.event_breakfast)+' 弁:'+Number(day.event_lunch_count || 0)+' 仙:'+Number(day.sendan_tea_count || 0));
      return rows.join("<br>");
    }

    function mealLabel(v) {
      return v === "need" ? "要" : v === "none" ? "不要" : "";
    }

    function transportSummary(p) {
      return ["previous_day", "event_day"].map(period => {
        const e = entryOf(p, period);
        if (!e.participates || e.transport === "none") return "";
        return jp[period] + "：" + (jp[e.transport] || e.transport);
      }).filter(Boolean).join("<br>");
    }

    function summary(p) {
      const labels = p.entries.filter(e => e.participates).map(e => jp[e.period] || e.period);
      return labels.length ? labels.join(" / ") + " 参加" : "参加日なし";
    }

    function entryOf(p, period) {
      return p.entries.find(e => e.period === period) || {};
    }

    function externalSum(field) {
      return externalParticipation.reduce((sum, row) => sum + Number(row[field] || 0), 0);
    }

    function compactExternalDenokaiName(name) {
      const compact = String(name || "")
        .replaceAll("泉珠", "")
        .replaceAll("準総壇", "")
        .replaceAll("総壇", "")
        .replaceAll("伝道会", "")
        .replaceAll("公壇", "")
        .trim();
      return compact || String(name || "");
    }

    function denokaiLabel(name) {
      return "【" + escapeText(name) + "】";
    }

    function participantDenokaiLabel(name) {
      return "(" + escapeText(name) + ")";
    }

    function participantDenokaiLabelText(name) {
      return "(" + String(name || "") + ")";
    }

    function externalDenokaiLabel(name) {
      return "【他聖院：" + escapeText(compactExternalDenokaiName(name)) + "】";
    }

    function externalDenokaiShortLabel(name) {
      return escapeText(compactExternalDenokaiName(name));
    }

    function participantDisplayNameHtml(p) {
      return escapeText(p.name) + participantDenokaiLabel(p.denokai_name);
    }

    function participantDisplayNameText(p) {
      return String(p.name || "") + participantDenokaiLabelText(p.denokai_name);
    }

    function externalParticipationRows(field, unit = "名") {
      const rows = externalParticipation
        .filter(row => Number(row[field] || 0) > 0)
        .map(row => '<tr class="external-summary-row"><td>'+externalDenokaiShortLabel(row.denokai_name)+'</td><td>'+Number(row[field] || 0)+unit+'</td><td class="checkcol"></td></tr>')
        .join("");
      return rows ? '<tr class="external-heading"><th colspan="3">他聖院</th></tr>'+rows : "";
    }

    function renderMealList() {
      const mealDefs = [
        { title:"前日 昼食", key:"previous_lunch", period:"previous_day", field:"previous_lunch", unit:"名" },
        { title:"前日 夕食", key:"previous_dinner", period:"previous_day", field:"previous_dinner", unit:"名" },
        { title:"当日 朝食", key:"event_breakfast", period:"event_day", field:"event_breakfast", unit:"名" }
      ];
      const freeMeal = def => {
        const people = def.period === "external" ? [] : participants.filter(p => entryOf(p, def.period).participates && entryOf(p, def.period)[def.field] === "need");
        const external = externalSum(def.key);
        const printList = def.key === "previous_lunch" ? previousLunchPrintList(people, def.key) : "";
        return '<div class="meal-card meal-'+def.key+'"><h3>'+def.title+'：'+(people.length + external)+def.unit+'</h3>'+printList+denokaiBreakdown(people, () => "", "確認", externalParticipationRows(def.key))+'</div>';
      };
      const lunchPeople = participants.map(p => ({ p, count: Number(entryOf(p, "event_day").event_lunch_count || 0) })).filter(x => entryOf(x.p, "event_day").participates && x.count > 0);
      const lunchTotal = lunchPeople.reduce((sum, x) => sum + x.count, 0);
      const paidExternal = externalSum("event_lunch_count");
      const paidLunch = '<div class="meal-card meal-event_lunch"><h3>当日 弁当：'+(lunchTotal + paidExternal)+'個</h3>'+bentoTable(p => Number(entryOf(p, "event_day").event_lunch_count || 0), paidExternal)+'</div>';
      const previousMeals = '<div class="meal-period meal-previous-period"><h3>前日</h3><div class="meal-grid">'+freeMeal(mealDefs[0])+freeMeal(mealDefs[1])+'</div></div>';
      const eventMeals = '<div class="meal-period meal-event-period"><h3>当日</h3><div class="meal-grid">'+freeMeal(mealDefs[2])+paidLunch+'</div></div>';
      $("mealList").innerHTML = previousMeals+eventMeals;
    }

    function previousLunchPrintList(people, key) {
      const internalRows = master.denokai.flatMap(d => {
        const names = people.filter(p => p.denokai_name === d.name);
        if (!names.length) return [];
        return '<div class="meal-print-group"><div class="meal-print-group-title"><span>'+denokaiLabel(d.name)+'</span><span>'+names.length+'名</span></div>'+names
          .map(p => '<div class="meal-print-item"><span>'+escapeText(p.name)+'</span><span class="meal-print-check"></span></div>')
          .join("")+'</div>';
      });
      const externalRows = externalParticipation
        .filter(row => Number(row[key] || 0) > 0)
        .map(row => '<div class="meal-print-group"><div class="meal-print-group-title"><span>'+externalDenokaiShortLabel(row.denokai_name)+'</span><span>'+Number(row[key] || 0)+'名</span></div><div class="meal-print-item"><span>人数確認</span><span class="meal-print-check"></span></div></div>');
      return '<div class="print-only meal-print-list">'+internalRows.concat(externalRows).join("")+'</div>';
    }

    function renderTeaList() {
      const unitPrice = 300;
      const rows = master.denokai.map(d => {
        const people = participants.filter(p => p.denokai_name === d.name);
        const count = people.reduce((sum, p) => sum + Number(entryOf(p, "event_day").sendan_tea_count || 0), 0);
        const receiverKey = "tea_receiver_" + d.id;
        const receiver = externalCounts[receiverKey] || "";
        return '<tr><td>'+denokaiLabel(d.name)+'</td><td><input class="report-input" data-external-text="'+receiverKey+'" value="'+escapeAttr(receiver)+'"></td><td>'+count+'本</td><td class="moneycol">'+(count * unitPrice).toLocaleString()+'円</td><td class="checkcol"></td></tr>';
      }).join("");
      const total = participants.reduce((sum, p) => sum + Number(entryOf(p, "event_day").sendan_tea_count || 0), 0);
      const external = externalSum("sendan_tea_count");
      const externalDetailRows = externalParticipation
        .filter(row => Number(row.sendan_tea_count || 0) > 0)
        .map(row => {
          const count = Number(row.sendan_tea_count || 0);
          return '<tr class="external-summary-row"><td>'+externalDenokaiShortLabel(row.denokai_name)+'</td><td></td><td>'+count+'本</td><td class="moneycol">'+(count * unitPrice).toLocaleString()+'円</td><td class="checkcol"></td></tr>';
        })
        .join("");
      const externalRows = externalDetailRows ? '<tr class="external-heading"><th colspan="5">他聖院</th></tr>'+externalDetailRows : "";
      $("teaList").innerHTML = '<h3>仙丹茶：'+(total + external)+'本</h3><div class="extra-counts"><button class="secondary" onclick="saveExternalCounts()">受取人を保存</button><span class="muted">単価：300円</span></div><div class="table-wrap"><table class="tea-table"><thead><tr><th>伝道会名</th><th>受取人氏名</th><th>本数</th><th class="moneycol">金額</th><th class="checkcol">確認</th></tr></thead><tbody>'+rows+externalRows+'</tbody></table></div>';
    }

    function denokaiBreakdown(people, suffix, suffixHeader = "数量", extraRows = "") {
      const rows = master.denokai.map(d => {
        const rows = people.filter(p => p.denokai_name === d.name);
        if (!rows.length) return "";
        return rows.map((p, i) => '<tr>'+(i === 0 ? '<td rowspan="'+rows.length+'">'+denokaiLabel(d.name)+'</td>' : '')+'<td>'+escapeText(p.name)+'</td><td class="checkcol">'+suffix(p)+'</td></tr>').join("");
      }).join("");
      return rows || extraRows ? '<div class="table-wrap compact-table"><table><thead><tr><th class="medium">伝道会名</th><th>氏名</th><th class="checkcol">'+suffixHeader+'</th></tr></thead><tbody>'+rows+extraRows+'</tbody></table></div>' : '<div class="muted">該当なし</div>';
    }

    function denokaiCountTable(valueFn, unit, external = 0) {
      const rows = master.denokai.map(d => {
        const people = participants.filter(p => p.denokai_name === d.name);
        const count = people.reduce((sum, p) => sum + valueFn(p), 0);
        return '<tr><td>'+denokaiLabel(d.name)+'</td><td>'+count+unit+'</td></tr>';
      }).join("");
      return '<div class="table-wrap"><table><thead><tr><th>伝道会</th><th>合計</th><th class="checkcol">確認</th></tr></thead><tbody>'+rows.replaceAll('</tr>', '<td class="checkcol"></td></tr>')+'<tr><td>他聖院分</td><td>'+external+unit+'</td><td class="checkcol"></td></tr></tbody></table></div>';
    }

    function bentoTable(valueFn, external = 0) {
      const unitPrice = Number(externalCounts.meal_event_lunch_price || 0);
      const priceLabel = unitPrice ? unitPrice + "円" : "未定";
      const rows = master.denokai.map(d => {
        const people = participants.filter(p => p.denokai_name === d.name);
        const count = people.reduce((sum, p) => sum + valueFn(p), 0);
        const receiverKey = "bento_receiver_" + d.id;
        const receiver = externalCounts[receiverKey] || "";
        const amount = unitPrice ? (count * unitPrice).toLocaleString() + "円" : "";
        return '<tr><td>'+denokaiLabel(d.name)+'</td><td><input class="report-input" data-external-text="'+receiverKey+'" value="'+escapeAttr(receiver)+'"></td><td>'+count+'個</td><td class="moneycol">'+amount+'</td><td class="checkcol"></td></tr>';
      }).join("");
      const externalDetailRows = externalParticipation
        .filter(row => Number(row.event_lunch_count || 0) > 0)
        .map(row => {
          const count = Number(row.event_lunch_count || 0);
          const amount = unitPrice ? (count * unitPrice).toLocaleString() + "円" : "";
          return '<tr class="external-summary-row"><td>'+externalDenokaiShortLabel(row.denokai_name)+'</td><td></td><td>'+count+'個</td><td class="moneycol">'+amount+'</td><td class="checkcol"></td></tr>';
        }).join("");
      const externalRows = externalDetailRows ? '<tr class="external-heading"><th colspan="5">他聖院</th></tr>'+externalDetailRows : "";
      return '<div class="extra-counts"><label>弁当単価<input type="number" min="0" value="'+unitPrice+'" data-external-count="meal_event_lunch_price" placeholder="未定"></label><button class="secondary" onclick="saveExternalCounts()">単価・受取人を保存</button><span class="muted">現在：'+priceLabel+'</span></div><div class="table-wrap"><table class="bento-table"><thead><tr><th>伝道会名</th><th>受取人氏名</th><th>合計数</th><th class="moneycol">合計金額</th><th class="checkcol">確認</th></tr></thead><tbody>'+rows+externalRows+'</tbody></table></div>';
    }

    function externalInputs(prefix, items) {
      return '<div class="extra-counts">'+items.map(([key, label]) => '<label>'+label+'<input type="number" min="0" value="'+Number(externalCounts[key] || 0)+'" data-external-count="'+key+'"></label>').join("")+'<button class="secondary" onclick="saveExternalCounts()">他聖院分を保存</button></div>';
    }

    window.saveExternalCounts = async () => {
      const counts = {};
      const texts = {};
      document.querySelectorAll("[data-external-count]").forEach(input => counts[input.dataset.externalCount] = Number(input.value || 0));
      document.querySelectorAll("[data-external-text]").forEach(input => texts[input.dataset.externalText] = input.value || "");
      const res = await fetch("/api/external-counts", { method:"POST", headers:{ "content-type":"application/json" }, body: JSON.stringify({ counts, texts }) });
      if (!res.ok) return alert("保存できませんでした");
      await loadExternalCounts();
      renderPage(activePageId());
      alert("保存しました");
    }

    function renderReportList() {
      const items = [
        ["report_sendan_tea", "仙丹茶", "本"],
        ["report_myouou_fuda", "明王札", "枚"],
        ["report_senshu_bokusen", "泉珠卜占", "件"],
        ["report_shouzai_set", "招財玉", "組"],
        ["report_shouzai_piece", "招財玉", "個"]
      ];
      const rows = items.map(([key, label, unit]) => {
        return '<tr><td>'+label+'</td><td><input class="report-input" type="number" min="0" inputmode="numeric" value="'+Number(externalCounts[key] || 0)+'" data-external-count="'+key+'" onfocus="this.select()"></td><td>'+unit+'</td></tr>';
      }).join("");
      $("reportList").innerHTML = '<div class="table-wrap report-table"><table><thead><tr><th>項目</th><th class="medium">数量</th><th class="narrow">単位</th></tr></thead><tbody>'+rows+'</tbody></table></div><div class="row" style="margin-top:10px"><button class="secondary" onclick="saveExternalCounts()">報告書用を保存</button></div>';
    }

    const aggregationGroups = [
      { label:"得道者数", items:[["tokudo_target", "目標", "target"], ["tokudo_total", "累計", "total"], ["tokudo_rate", "達成率", "rate", "tokudo_target", "tokudo_total"]] },
      { label:"天地免劫護摩木", items:[["tenchi_target", "目標", "fixed"], ["tenchi_total", "累計", "total"], ["tenchi_rate", "達成率", "rate", "tenchi_target", "tenchi_total"]] },
      { label:"各種護摩木", items:[["goma_combined_target", "合計目標", "computed"], ["hachidai_target", "内 明王数<br>(御請訓式)", "computed"], ["hachidai_total", "八大累計", "total"], ["other_total", "その他<br>累計", "total"], ["goma_combined_remaining", "残り", "computed"], ["goma_combined_rate", "達成率", "rate", "goma_combined_target", "goma_combined_total"]] },
      { label:"三會龍華之御柱", items:[["sangae_target", "目標", "fixed"], ["sangae_total", "累計", "total"], ["sangae_rate", "達成率", "rate", "sangae_target", "sangae_total"]] },
      { label:"三期滅劫之霊木", items:[["sanmi_target", "目標", "fixed"], ["sanmi_total", "累計", "total"], ["sanmi_rate", "達成率", "rate", "sanmi_target", "sanmi_total"]] },
      { label:"如意棒", items:[["nyoibou_target", "目標", "fixed"], ["nyoibou_total", "累計", "total"], ["nyoibou_rate", "達成率", "rate", "nyoibou_target", "nyoibou_total"]] },
      { label:"八大明王札", items:[["myouou_fuda_target", "目標", "target"], ["myouou_fuda_total", "累計", "total"], ["myouou_fuda_rate", "達成率", "rate", "myouou_fuda_target", "myouou_fuda_total"]] },
      { label:"明王招財玉", items:[["shouzai_dama_target", "目標", "target"], ["shouzai_dama_total", "累計", "total"], ["shouzai_dama_rate", "達成率", "rate", "shouzai_dama_target", "shouzai_dama_total"]] },
      { label:"各種符", items:[["fuda_target", "目標", "target"], ["fuda_total", "累計", "total"], ["fuda_rate", "達成率", "rate", "fuda_target", "fuda_total"]] },
      { label:"御神水・泉・龍華水等", items:[["water_target", "目標", "target"], ["water_total", "累計", "total"], ["water_rate", "達成率", "rate", "water_target", "water_total"]] }
    ];

    const templeSummaryColumns = [
      { label:"得道者数", target:"tokudo_target", total:"tokudo_total", unit:"人" },
      { label:"天地免劫護摩木", target:"tenchi_target", total:"tenchi_total", unit:"本" },
      { label:"各種護摩木", target:"goma_combined_target", total:"goma_combined_total", unit:"本" },
      { label:"八大明王如意棒", target:"nyoibou_target", total:"nyoibou_total", unit:"本" },
      { label:"三期滅劫之霊木", target:"sanmi_target", total:"sanmi_total", unit:"本" },
      { label:"三會龍華之御柱", target:"sangae_target", total:"sangae_total", unit:"本" },
      { label:"八大明王札", target:"myouou_fuda_target", total:"myouou_fuda_total", unit:"体" },
      { label:"明王招財玉", target:"shouzai_dama_target", total:"shouzai_dama_total", unit:"組" },
      { label:"各種符", target:"fuda_target", total:"fuda_total", unit:"枚" },
      { label:"御神水・泉・龍華水等", target:"water_target", total:"water_total", unit:"箱" }
    ];

    const activeAltarDefaults = {
      "大江戸": 3,
      "お台場": 6,
      "羽田": 11,
      "かながわ": 15,
      "富士山": 4,
      "駿天": 5,
      "埼玉": 8,
      "千葉": 15,
      "山梨": 5
    };

    const fixedTargetDefaults = {
      tenchi_target: 3100,
      hachidai_target: 10000,
      goma_combined_target: 31000,
      nyoibou_target: 320,
      sanmi_target: 300,
      sangae_target: 300
    };

    const lockedVariableTargetTotals = {
      tokudo_target: "tokudo_total",
      myouou_fuda_target: "myouou_fuda_total",
      shouzai_dama_target: "shouzai_dama_total",
      fuda_target: "fuda_total",
      water_target: "water_total"
    };

    function aggregationEditableDenokaiId() {
      return Number($("aggregationDenokai")?.value || $("denokai")?.value || 0);
    }

    function isAggregationAdmin() {
      return new URLSearchParams(window.location.search).get("admin") === "1";
    }

    function aggregationValue(denokaiId, key) {
      if (key === "active_altars") {
        const savedKey = denokaiId + ":" + key;
        if (Object.prototype.hasOwnProperty.call(aggregationEntries, savedKey)) return Number(aggregationEntries[savedKey] || 0);
        const denokai = master.denokai.find(d => Number(d.id) === Number(denokaiId));
        return Number(activeAltarDefaults[denokai?.name] || 0);
      }
      if (Object.prototype.hasOwnProperty.call(fixedTargetDefaults, key) && !Object.prototype.hasOwnProperty.call(aggregationEntries, denokaiId + ":" + key)) {
        return allocatedTargetValue(denokaiId, key);
      }
      return Number(aggregationEntries[denokaiId + ":" + key] || 0);
    }

    function allocatedTargetValue(denokaiId, key) {
      const total = fixedTargetTotal(key);
      const rows = master.denokai.map(d => {
        const altars = aggregationValue(d.id, "active_altars");
        const raw = total * altars / 72;
        return { id:Number(d.id), base:Math.floor(raw), fraction:raw - Math.floor(raw) };
      });
      const remainder = total - rows.reduce((sum, row) => sum + row.base, 0);
      rows
        .sort((a, b) => b.fraction - a.fraction || a.id - b.id)
        .slice(0, remainder)
        .forEach(row => row.base += 1);
      return rows.find(row => row.id === Number(denokaiId))?.base || 0;
    }

    function fixedTargetTotal(key) {
      const saved = externalCounts["fixed_" + key];
      return saved === undefined || saved === "" ? Number(fixedTargetDefaults[key] || 0) : Number(saved || 0);
    }

    function isVariableTargetLocked(denokaiId, key) {
      const totalKey = lockedVariableTargetTotals[key];
      return !!totalKey && aggregationValue(denokaiId, totalKey) > 0 && Object.prototype.hasOwnProperty.call(aggregationEntries, denokaiId + ":" + key);
    }

    function aggregationComputedValue(denokaiId, key) {
      if (key === "goma_combined_total") return aggregationValue(denokaiId, "hachidai_total") + aggregationValue(denokaiId, "other_total");
      if (key === "goma_combined_remaining") return Math.max(0, aggregationValue(denokaiId, "goma_combined_target") - aggregationComputedValue(denokaiId, "goma_combined_total"));
      return aggregationValue(denokaiId, key);
    }

    function aggregationRate(denokaiId, targetKey, totalKey) {
      const target = aggregationValue(denokaiId, targetKey);
      if (!target) return "0%";
      return Math.round(aggregationComputedValue(denokaiId, totalKey) / target * 100) + "%";
    }

    function aggregationColumnItems() {
      return aggregationGroups.flatMap(group => group.items.map(item => ({ group, item })));
    }

    function renderArrangementList() {
      if (!$("arrangementList")) return;
      const rows = arrangements.map((row, index) => {
        const details = arrangementDetails.filter(detail => Number(detail.arrangement_id) === Number(row.id));
        const detailBlock = detailEnabled(row.category)
          ? arrangementDetailBlock(row, details)
          : arrangementNoteInput(row);
        const categoryCell = Number(row.id) > 9
          ? '<input class="arrangement-category-input" data-arrangement-field="category" data-arrangement-id="'+row.id+'" value="'+escapeAttr(row.category || '')+'" placeholder="分類名を入力">'
          : escapeText(row.category);
        const bandClass = index % 2 === 0 ? "arrangement-row-blue" : "arrangement-row-purple";
        const detailClass = detailEnabled(row.category) ? " arrangement-has-details" : "";
        return '<tr class="'+bandClass+detailClass+'" data-arrangement-row="'+row.id+'">'
          +'<th class="arrangement-category">'+categoryCell+'</th>'
          +'<td><input data-arrangement-field="destination" data-arrangement-id="'+row.id+'" value="'+escapeAttr(row.destination || '')+'" placeholder="'+(row.kind === '届け出' ? '届け出先' : '手配先')+'"></td>'
          +'<td><input data-arrangement-field="handler" data-arrangement-id="'+row.id+'" value="'+escapeAttr(row.handler || '')+'" placeholder="担当者"></td>'
          +'<td class="arrangement-date"><input type="text" inputmode="numeric" data-arrangement-field="arranged_on" data-arrangement-id="'+row.id+'" value="'+escapeAttr(arrangementDateDisplay(row.arranged_on || ""))+'" placeholder="mm/dd"></td>'
          +'<td class="arrangement-date"><input type="text" inputmode="numeric" data-arrangement-field="received_on" data-arrangement-id="'+row.id+'" value="'+escapeAttr(arrangementDateDisplay(row.received_on || ""))+'" placeholder="mm/dd"></td>'
          +'<td class="arrangement-detail-cell">'+detailBlock+'</td>'
          +'</tr>';
      }).join("");
      const cols = '<colgroup><col style="width:102px"><col style="width:150px"><col style="width:120px"><col style="width:104px"><col style="width:96px"><col></colgroup>';
      $("arrangementList").innerHTML = '<div class="table-wrap"><table class="arrangement-table">'+cols+'<thead><tr><th>分類</th><th>手配・届け出先</th><th>担当者</th><th>手配・届け出日</th><th>受取・確認日</th><th>明細</th></tr></thead><tbody>'+rows+'</tbody></table></div><button class="secondary arrangement-category-add" id="addArrangementCategory">＋分類追加</button>';
      document.querySelectorAll("[data-arrangement-field]").forEach(input => input.addEventListener("change", saveArrangementInput));
      document.querySelectorAll("[data-arrangement-detail-field]").forEach(input => input.addEventListener("change", saveArrangementDetailInput));
      document.querySelectorAll("[data-arrangement-add]").forEach(button => button.addEventListener("click", addArrangementDetail));
      $("addArrangementCategory")?.addEventListener("click", addArrangementCategory);
    }

    function renderMeetingMaterials() {
      renderMeetingHeader();
      renderMeetingTopicList();
      renderMeetingAnswerList();
      renderMeetingDecisions();
      loadMeetingAttachments();
    }

    function renderMiscTaskList() {
      if (!$("miscTaskList")) return;
      const statusOptions = ["未着手", "進行中", "確認待ち", "完了"];
      const rows = miscTasks.map(task => '<tr>'
        +'<td><input type="number" min="1" data-misc-field="sort_order" data-misc-id="'+task.id+'" value="'+Number(task.sort_order || 0)+'"><div class="general-print-cell">'+Number(task.sort_order || 0)+'</div></td>'
        +'<td><input data-misc-field="category" data-misc-id="'+task.id+'" value="'+escapeAttr(task.category || '')+'" placeholder="分類"><div class="general-print-cell">'+escapeText(task.category || '')+'</div></td>'
        +'<td><textarea rows="2" data-misc-field="title" data-misc-id="'+task.id+'" placeholder="業務内容">'+escapeText(task.title || '')+'</textarea><div class="general-print-cell">'+escapeText(task.title || '')+'</div></td>'
        +'<td><input data-misc-field="timing" data-misc-id="'+task.id+'" value="'+escapeAttr(task.timing || '')+'" placeholder="例：前日・当日"><div class="general-print-cell">'+escapeText(task.timing || '')+'</div></td>'
        +'<td><input data-misc-field="handler" data-misc-id="'+task.id+'" value="'+escapeAttr(task.handler || '')+'" placeholder="担当者"><div class="general-print-cell">'+escapeText(task.handler || '')+'</div></td>'
        +'<td><select data-misc-field="status" data-misc-id="'+task.id+'">'+statusOptions.map(status => '<option value="'+status+'" '+(status === task.status ? "selected" : "")+'>'+status+'</option>').join("")+'</select><div class="general-print-cell">'+escapeText(task.status || '')+'</div></td>'
        +'<td><textarea rows="2" data-misc-field="memo" data-misc-id="'+task.id+'" placeholder="メモ">'+escapeText(task.memo || '')+'</textarea><div class="general-print-cell">'+escapeText(task.memo || '')+'</div></td>'
        +'<td class="actions"><button type="button" class="danger" data-misc-delete="'+task.id+'">削除</button></td>'
        +'</tr>').join("");
      $("miscTaskList").innerHTML = '<div class="table-wrap"><table class="misc-table">'
        +'<thead><tr><th class="narrow">順番</th><th class="category-col">分類</th><th>業務内容</th><th class="timing-col">時期</th><th class="handler-col">担当</th><th class="status-col">状況</th><th>メモ</th><th class="actions">操作</th></tr></thead>'
        +'<tbody>'+rows+'</tbody></table></div>';
      document.querySelectorAll("[data-misc-field]").forEach(input => input.addEventListener("change", saveMiscTaskInput));
      document.querySelectorAll("[data-misc-delete]").forEach(button => button.addEventListener("click", deleteMiscTaskAction));
      if ($("addMiscTask")) $("addMiscTask").onclick = addMiscTask;
    }

    function miscTaskPayload(id) {
      const payload = { id:Number(id) };
      document.querySelectorAll('[data-misc-id="'+CSS.escape(String(id))+'"]').forEach(input => {
        payload[input.dataset.miscField] = input.value;
      });
      return payload;
    }

    async function saveMiscTaskInput(e) {
      const id = e.target.dataset.miscId;
      const res = await fetch("/api/general-affairs-tasks", { method:"POST", headers:{ "content-type":"application/json" }, body: JSON.stringify(miscTaskPayload(id)) });
      if (!res.ok) return alert((await res.json()).error || "総務業務を保存できませんでした");
      await loadMiscTasks();
      renderMiscTaskList();
    }

    async function addMiscTask() {
      const res = await fetch("/api/general-affairs-tasks", { method:"POST", headers:{ "content-type":"application/json" }, body: JSON.stringify({ category: "総務", title: "追加業務", status: "未着手" }) });
      if (!res.ok) return alert((await res.json()).error || "総務業務を追加できませんでした");
      await loadMiscTasks();
      renderMiscTaskList();
    }

    async function deleteMiscTaskAction(e) {
      const id = Number(e.target.dataset.miscDelete || 0);
      if (!await confirmAction("総務業務を削除しますか？")) return;
      const res = await fetch("/api/general-affairs-tasks/"+id, { method:"DELETE" });
      if (!res.ok) return alert("総務業務を削除できませんでした");
      await loadMiscTasks();
      renderMiscTaskList();
    }

    function renderGeneralAffairsTabs() {
      document.querySelectorAll("[data-general-view]").forEach(button => {
        button.onclick = () => {
          const view = button.dataset.generalView;
          localStorage.setItem("goma.activeGeneralView", view);
          document.querySelectorAll("[data-general-view]").forEach(tab => tab.classList.toggle("active", tab.dataset.generalView === view));
          $("generalTasksPanel")?.classList.toggle("active", view === "tasks");
          $("generalSchedulePanel")?.classList.toggle("active", view === "schedule");
          $("generalTimetablePanel")?.classList.toggle("active", view === "timetable");
        };
      });
      const saved = localStorage.getItem("goma.activeGeneralView") || "tasks";
      document.querySelector('[data-general-view="'+CSS.escape(saved)+'"]')?.click();
    }

    function activeGeneralTimetableDay() {
      return localStorage.getItem("goma.activeGeneralTimetableDay") === "当日" ? "当日" : "前日";
    }

    function renderGeneralTimetableTabs() {
      document.querySelectorAll("[data-general-time-day]").forEach(button => {
        button.onclick = () => {
          localStorage.setItem("goma.activeGeneralTimetableDay", button.dataset.generalTimeDay || "前日");
          renderGeneralTimetableTabs();
          renderGeneralTimetableList();
        };
      });
      const day = activeGeneralTimetableDay();
      document.querySelectorAll("[data-general-time-day]").forEach(button => {
        button.classList.toggle("active", button.dataset.generalTimeDay === day);
      });
      if ($("generalTimetablePrintTitle")) {
        $("generalTimetablePrintTitle").textContent = "第32回八大明王護摩供 総務 " + day + "タイムテーブル";
      }
    }

    function renderGeneralScheduleList() {
      if (!$("generalScheduleList")) return;
      const statusOptions = ["未着手", "進行中", "確認待ち", "完了"];
      const rows = generalSchedules.map(row => '<tr>'
        +'<td><input type="number" min="1" data-general-schedule-field="sort_order" data-general-schedule-id="'+row.id+'" value="'+Number(row.sort_order || 0)+'"><div class="general-print-cell">'+Number(row.sort_order || 0)+'</div></td>'
        +'<td><input data-general-schedule-field="department" data-general-schedule-id="'+row.id+'" value="'+escapeAttr(row.department || '')+'" placeholder="部署"><div class="general-print-cell">'+escapeText(row.department || '')+'</div></td>'
        +'<td><input data-general-schedule-field="timing" data-general-schedule-id="'+row.id+'" value="'+escapeAttr(row.timing || '')+'" placeholder="時期"><div class="general-print-cell">'+escapeText(row.timing || '')+'</div></td>'
        +'<td><textarea rows="2" data-general-schedule-field="content" data-general-schedule-id="'+row.id+'" placeholder="予定内容">'+escapeText(row.content || '')+'</textarea><div class="general-print-cell">'+escapeText(row.content || '')+'</div></td>'
        +'<td><input data-general-schedule-field="handler" data-general-schedule-id="'+row.id+'" value="'+escapeAttr(row.handler || '')+'" placeholder="担当"><div class="general-print-cell">'+escapeText(row.handler || '')+'</div></td>'
        +'<td><select data-general-schedule-field="status" data-general-schedule-id="'+row.id+'">'+statusOptions.map(status => '<option value="'+status+'" '+(status === row.status ? "selected" : "")+'>'+status+'</option>').join("")+'</select><div class="general-print-cell">'+escapeText(row.status || '')+'</div></td>'
        +'<td><textarea rows="2" data-general-schedule-field="memo" data-general-schedule-id="'+row.id+'" placeholder="メモ">'+escapeText(row.memo || '')+'</textarea><div class="general-print-cell">'+escapeText(row.memo || '')+'</div></td>'
        +'</tr>').join("");
      $("generalScheduleList").innerHTML = '<div class="table-wrap"><table class="schedule-table"><thead><tr><th class="narrow">順番</th><th class="category-col">部署</th><th class="timing-col">時期</th><th>予定内容</th><th class="handler-col">担当</th><th class="status-col">状況</th><th>メモ</th></tr></thead><tbody>'+rows+'</tbody></table></div>';
      document.querySelectorAll("[data-general-schedule-field]").forEach(input => input.addEventListener("change", saveGeneralScheduleInput));
      if ($("addGeneralSchedule")) $("addGeneralSchedule").onclick = addGeneralSchedule;
    }

    function generalSchedulePayload(id) {
      const payload = { id:Number(id) };
      document.querySelectorAll('[data-general-schedule-id="'+CSS.escape(String(id))+'"]').forEach(input => {
        payload[input.dataset.generalScheduleField] = input.value;
      });
      return payload;
    }

    async function saveGeneralScheduleInput(e) {
      const id = e.target.dataset.generalScheduleId;
      const res = await fetch("/api/general-affairs-schedules", { method:"POST", headers:{ "content-type":"application/json" }, body: JSON.stringify(generalSchedulePayload(id)) });
      if (!res.ok) return alert((await res.json()).error || "全体予定を保存できませんでした");
      await loadGeneralSchedules();
      renderGeneralScheduleList();
    }

    async function addGeneralSchedule() {
      const res = await fetch("/api/general-affairs-schedules", { method:"POST", headers:{ "content-type":"application/json" }, body: JSON.stringify({ department: "追加部署", content: "追加予定", status: "未着手" }) });
      if (!res.ok) return alert((await res.json()).error || "全体予定を追加できませんでした");
      await loadGeneralSchedules();
      renderGeneralScheduleList();
    }

    function renderGeneralTimetableList() {
      if (!$("generalTimetableList")) return;
      const activeDay = activeGeneralTimetableDay();
      const rows = generalTimetable.filter(row => row.day_label === activeDay).map(row => '<tr>'
        +'<td><input type="number" min="1" data-general-time-field="sort_order" data-general-time-id="'+row.id+'" value="'+Number(row.sort_order || 0)+'"><div class="general-print-cell">'+Number(row.sort_order || 0)+'</div></td>'
        +'<td><input data-general-time-field="time_label" data-general-time-id="'+row.id+'" value="'+escapeAttr(row.time_label || '')+'" placeholder="時刻"><div class="general-print-cell">'+escapeText(row.time_label || '')+'</div></td>'
        +'<td><textarea rows="2" data-general-time-field="content" data-general-time-id="'+row.id+'" placeholder="内容">'+escapeText(row.content || '')+'</textarea><div class="general-print-cell">'+escapeText(row.content || '')+'</div></td>'
        +'<td><textarea rows="2" data-general-time-field="memo" data-general-time-id="'+row.id+'" placeholder="備考">'+escapeText(row.memo || '')+'</textarea><div class="general-print-cell">'+escapeText(row.memo || '')+'</div></td>'
        +'</tr>').join("");
      $("generalTimetableList").innerHTML = '<div class="table-wrap"><table class="timetable-table"><thead><tr><th class="narrow">順番</th><th class="timing-col">時刻</th><th>内容</th><th>備考</th></tr></thead><tbody>'+rows+'</tbody></table></div>';
      document.querySelectorAll("[data-general-time-field]").forEach(input => input.addEventListener("change", saveGeneralTimetableInput));
      if ($("addGeneralTimetable")) $("addGeneralTimetable").onclick = addGeneralTimetable;
    }

    function generalTimetablePayload(id) {
      const current = generalTimetable.find(row => Number(row.id) === Number(id)) || {};
      const payload = { id:Number(id), day_label: current.day_label || activeGeneralTimetableDay() };
      document.querySelectorAll('[data-general-time-id="'+CSS.escape(String(id))+'"]').forEach(input => {
        payload[input.dataset.generalTimeField] = input.value;
      });
      return payload;
    }

    async function saveGeneralTimetableInput(e) {
      const id = e.target.dataset.generalTimeId;
      const res = await fetch("/api/general-affairs-timetable", { method:"POST", headers:{ "content-type":"application/json" }, body: JSON.stringify(generalTimetablePayload(id)) });
      if (!res.ok) return alert((await res.json()).error || "タイムテーブルを保存できませんでした");
      await loadGeneralTimetable();
      renderGeneralTimetableList();
    }

    async function addGeneralTimetable() {
      const res = await fetch("/api/general-affairs-timetable", { method:"POST", headers:{ "content-type":"application/json" }, body: JSON.stringify({ day_label: activeGeneralTimetableDay(), content: "追加予定" }) });
      if (!res.ok) return alert((await res.json()).error || "タイムテーブルを追加できませんでした");
      await loadGeneralTimetable();
      renderGeneralTimetableList();
    }

    function activeMeeting() {
      return meetings.find(row => Number(row.id) === Number(activeMeetingId)) || meetings[0] || { id: 0, meeting_date: "", title: "", decisions: "" };
    }

    function meetingLabel(meeting) {
      const date = String(meeting.meeting_date || "").trim();
      const title = String(meeting.title || "").trim() || "会議";
      return (date ? date + " " : "") + title;
    }

    function parseMeetingDate(value) {
      const match = String(value || "").match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
      return match ? { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) } : null;
    }

    function nextMeetingDate() {
      const usedDates = new Set(meetings.map(meeting => String(meeting.meeting_date || "")));
      return meetingSchedule.find(date => !usedDates.has(date)) || "";
    }

    function meetingDateLabel(date) {
      return date + "（日）" + (date === "2027/05/09" ? " 最終" : "");
    }

    function nextMeetingTitle() {
      const highest = meetings.reduce((max, meeting) => {
        const match = String(meeting.title || "").match(/^第(\d+)回会議$/);
        return match ? Math.max(max, Number(match[1])) : max;
      }, 0);
      return "第" + (highest + 1) + "回会議";
    }

    function renderMeetingHeader() {
      if (!$("meetingSelect")) return;
      const options = meetings.map(meeting => '<option value="'+meeting.id+'">'+escapeText(meetingLabel(meeting))+'</option>').join("");
      $("meetingSelect").innerHTML = options;
      $("meetingSelect").value = String(activeMeetingId || meetings[0]?.id || "");
      const meeting = activeMeeting();
      const dateOptions = meetingSchedule.includes(meeting.meeting_date)
        ? meetingSchedule
        : [meeting.meeting_date].filter(Boolean).concat(meetingSchedule);
      $("meetingDate").innerHTML = dateOptions.map(date => '<option value="'+date+'">'+meetingDateLabel(date)+'</option>').join("");
      $("meetingDate").value = meeting.meeting_date || meetingSchedule[0];
      $("meetingTitle").value = meeting.title || "";
      $("meetingDecisions").value = meeting.decisions || "";
      $("meetingPrintDecisions").textContent = meeting.decisions || "";
      const titleParts = ["第32回八大明王護摩供", meetingLabel(meeting), "会議資料"].filter(Boolean);
      document.querySelector("#meetingPage .meeting-print-title").textContent = titleParts.join(" ");
    }

    function renderMeetingDecisions() {
      const meeting = activeMeeting();
      if ($("meetingDecisions")) $("meetingDecisions").value = meeting.decisions || "";
      if ($("meetingPrintDecisions")) $("meetingPrintDecisions").textContent = meeting.decisions || "";
    }

    function renderMeetingTopicList() {
      if (!$("meetingTopicList")) return;
      const rows = meetingTopics.map(topic => '<tr>'
        +'<td><input type="number" min="1" data-meeting-topic-field="sort_order" data-meeting-topic-id="'+topic.id+'" value="'+Number(topic.sort_order || 0)+'"></td>'
        +'<td><input data-meeting-topic-field="title" data-meeting-topic-id="'+topic.id+'" value="'+escapeAttr(topic.title || '')+'"></td>'
        +'<td><input data-meeting-topic-field="description" data-meeting-topic-id="'+topic.id+'" value="'+escapeAttr(topic.description || '')+'"></td>'
        +'<td class="actions"><button type="button" class="danger" data-meeting-topic-delete="'+topic.id+'">削除</button></td>'
        +'</tr>').join("");
      $("meetingTopicList").innerHTML = '<div class="table-wrap"><table class="meeting-topic-table"><thead><tr><th class="narrow">順番</th><th>議題</th><th>説明</th><th class="actions">操作</th></tr></thead><tbody>'+rows+'</tbody></table></div>';
      document.querySelectorAll("[data-meeting-topic-field]").forEach(input => input.addEventListener("change", saveMeetingTopicInput));
      document.querySelectorAll("[data-meeting-topic-delete]").forEach(button => button.addEventListener("click", deleteMeetingTopicAction));
    }

    function renderMeetingAnswerList() {
      if (!$("meetingAnswerList")) return;
      if (!meetingTopics.length) {
        $("meetingAnswerList").innerHTML = '<div class="muted">議題を追加してください</div>';
        return;
      }
      const selectedDenokai = Number($("meetingDenokai")?.value || $("denokai")?.value || 0);
      const headers = meetingTopics.map(topic => '<th><div>'+escapeText(topic.title || '')+'</div>'+(topic.description ? '<small>'+escapeText(topic.description)+'</small>' : '')+'</th>').join("");
      const rows = master.denokai.map(denokai => {
        const canEdit = Number(denokai.id) === selectedDenokai;
        const cells = meetingTopics.map(topic => {
          const key = topic.id + ":" + denokai.id;
          const value = meetingAnswers[key] || "";
          const editor = '<textarea class="meeting-answer-input" rows="3" data-meeting-answer-topic="'+topic.id+'" data-meeting-answer-denokai="'+denokai.id+'" '+(canEdit ? "" : "disabled")+'>'+escapeText(value)+'</textarea>';
          return '<td>'+editor+'<div class="meeting-print-answer">'+escapeText(value || '')+'</div></td>';
        }).join("");
        return '<tr><th>'+denokaiLabel(denokai.name)+'</th>'+cells+'</tr>';
      }).join("");
      $("meetingAnswerList").innerHTML = '<div class="table-wrap"><table class="meeting-answer-table"><thead><tr><th>伝道会</th>'+headers+'</tr></thead><tbody>'+rows+'</tbody></table></div>';
      document.querySelectorAll("[data-meeting-answer-topic]").forEach(input => input.addEventListener("change", saveMeetingAnswerInput));
    }

    async function addMeetingTopic() {
      const body = {
        meeting_id: activeMeetingId,
        title: $("meetingTopicTitle").value,
        description: $("meetingTopicDescription").value,
        sort_order: $("meetingTopicOrder").value
      };
      const res = await fetch("/api/meeting-topics", { method:"POST", headers:{ "content-type":"application/json" }, body: JSON.stringify(body) });
      if (!res.ok) return alert((await res.json()).error || "議題を追加できませんでした");
      $("meetingTopicTitle").value = "";
      $("meetingTopicDescription").value = "";
      $("meetingTopicOrder").value = "";
      await loadMeetingMaterials(activeMeetingId);
      renderMeetingMaterials();
    }

    async function saveMeetingTopicInput(e) {
      const id = Number(e.target.dataset.meetingTopicId);
      const topic = meetingTopics.find(row => Number(row.id) === id);
      if (!topic) return;
      const body = {
        id,
        meeting_id: activeMeetingId,
        title: document.querySelector('[data-meeting-topic-field="title"][data-meeting-topic-id="'+id+'"]')?.value || topic.title,
        description: document.querySelector('[data-meeting-topic-field="description"][data-meeting-topic-id="'+id+'"]')?.value || "",
        sort_order: document.querySelector('[data-meeting-topic-field="sort_order"][data-meeting-topic-id="'+id+'"]')?.value || topic.sort_order
      };
      const res = await fetch("/api/meeting-topics", { method:"POST", headers:{ "content-type":"application/json" }, body: JSON.stringify(body) });
      if (!res.ok) return alert((await res.json()).error || "議題を保存できませんでした");
      await loadMeetingMaterials(activeMeetingId);
      renderMeetingMaterials();
    }

    async function deleteMeetingTopicAction(e) {
      const id = Number(e.target.dataset.meetingTopicDelete);
      if (!await confirmAction("議題を削除しますか？")) return;
      const res = await fetch("/api/meeting-topics/"+id, { method:"DELETE" });
      if (!res.ok) return alert("議題を削除できませんでした");
      await loadMeetingMaterials(activeMeetingId);
      renderMeetingMaterials();
    }

    async function addMeeting() {
      const meetingDate = nextMeetingDate();
      if (!meetingDate) return alert("会議予定は2027/05/09まで登録されています");
      const body = { meeting_date: meetingDate, title: nextMeetingTitle(), decisions: "" };
      const res = await fetch("/api/meetings", { method:"POST", headers:{ "content-type":"application/json" }, body: JSON.stringify(body) });
      if (!res.ok) return alert((await res.json()).error || "会議を追加できませんでした");
      const result = await res.json();
      activeMeetingId = Number(result.id || 0);
      localStorage.setItem("goma.activeMeetingId", String(activeMeetingId));
      await loadMeetingMaterials(activeMeetingId);
      renderMeetingMaterials();
    }

    async function saveMeetingInfo() {
      const body = {
        id: activeMeetingId,
        meeting_date: $("meetingDate").value,
        title: $("meetingTitle").value,
        decisions: $("meetingDecisions").value
      };
      const res = await fetch("/api/meetings", { method:"POST", headers:{ "content-type":"application/json" }, body: JSON.stringify(body) });
      if (!res.ok) return alert((await res.json()).error || "会議情報を保存できませんでした");
      await loadMeetingMaterials(activeMeetingId);
      renderMeetingMaterials();
    }

    async function saveMeetingAnswerInput(e) {
      const input = e.target;
      const body = {
        meeting_id: activeMeetingId,
        topic_id: input.dataset.meetingAnswerTopic,
        denokai_id: input.dataset.meetingAnswerDenokai,
        answer: input.value
      };
      const res = await fetch("/api/meeting-answers", { method:"POST", headers:{ "content-type":"application/json" }, body: JSON.stringify(body) });
      if (!res.ok) return alert((await res.json()).error || "回答を保存できませんでした");
      meetingAnswers[body.topic_id + ":" + body.denokai_id] = body.answer;
      renderMeetingAnswerList();
    }

    let pendingMeetingFiles = [];

    async function loadMeetingAttachments() {
      const meetingId = activeMeetingId;
      if (!meetingId) return;
      try {
        const response = await fetch('/api/meeting-attachments?meeting_id='+encodeURIComponent(meetingId));
        if (!response.ok) throw new Error();
        const files = await response.json();
        if (meetingId !== activeMeetingId) return;
        $("meetingAttachmentList").innerHTML = files.length
          ? '<ul>'+files.map(file => '<li><a class="reference-title-link" target="_blank" rel="noopener" href="/api/meeting-attachments/'+escapeAttr(file.id)+'">'+escapeText(file.title)+'</a></li>').join('')+'</ul>'
          : '<div class="muted">添付資料はありません。</div>';
      } catch {
        if (meetingId === activeMeetingId) $("meetingAttachmentList").textContent = '添付資料を読み込めませんでした。';
      }
    }

    function bindMeetingAttachments() {
      const drop = $("meetingAttachmentDrop");
      const setFiles = files => {
        pendingMeetingFiles = Array.from(files);
        $("meetingAttachmentPending").innerHTML = pendingMeetingFiles.map(file => '<label>タイトル<input value="'+escapeAttr(file.name.replace(/\.pdf$/i, ''))+'"></label>').join('');
      };
      $("meetingAttachmentFiles").addEventListener('change', e => setFiles(e.target.files));
      ['dragenter', 'dragover'].forEach(name => drop.addEventListener(name, e => { e.preventDefault(); drop.classList.add('dragging'); }));
      ['dragleave', 'drop'].forEach(name => drop.addEventListener(name, e => { e.preventDefault(); drop.classList.remove('dragging'); }));
      drop.addEventListener('drop', e => setFiles(e.dataTransfer.files));
      $("meetingAttachmentUpload").addEventListener('click', async () => {
        const status = $("meetingAttachmentStatus");
        const meetingId = activeMeetingId;
        const inputs = Array.from($("meetingAttachmentPending").querySelectorAll('input'));
        if (!meetingId || !pendingMeetingFiles.length || pendingMeetingFiles.some((file, i) => !inputs[i]?.value.trim() || file.size > 1024*1024 || !file.name.toLowerCase().endsWith('.pdf'))) {
          status.textContent = 'タイトルとPDF（1件1MB以下）を確認してください。'; return;
        }
        $("meetingAttachmentUpload").disabled = true;
        $("meetingSelect").disabled = true;
        try {
          while (pendingMeetingFiles.length) {
            const input = $("meetingAttachmentPending").querySelector('input');
            const form = new FormData();
            form.append('file', pendingMeetingFiles[0]); form.append('meeting_id', String(meetingId)); form.append('title', input.value.trim());
            const response = await fetch('/api/meeting-attachments', { method:'POST', body:form });
            if (!response.ok) { const error = await response.json(); throw new Error(error.error || '登録できませんでした'); }
            pendingMeetingFiles.shift(); input.parentElement.remove();
          }
          $("meetingAttachmentFiles").value = '';
          status.textContent = '登録しました。';
        } catch (error) { status.textContent = error.message || '登録できませんでした。'; }
        finally {
          $("meetingAttachmentUpload").disabled = false;
          $("meetingSelect").disabled = false;
          await loadMeetingAttachments();
        }
      });
    }

    async function loadReferenceUploads() {
      try {
        const response = await fetch('/api/reference-uploads');
        if (!response.ok) throw new Error();
        const uploaded = await response.json();
        const builtIn = ${JSON.stringify(referenceDocuments)};
        referenceDocuments = builtIn.concat(uploaded.map(doc => ({ eventKey:String(doc.event_number), eventLabel:'第'+doc.event_number+'回八大明王護摩供', year:(Number(doc.event_number)+1995)+'年', category:doc.category, title:doc.title, href:'/api/reference-uploads/'+doc.id })));
        renderReferenceList();
      } catch {
        $("referenceStatus").textContent = '資料の読み込みに失敗しました。もう一度開いてください。';
      }
    }

    function bindReferenceUpload() {
      const drop = $("referenceDrop");
      const setFiles = files => {
        referenceFiles = Array.from(files).map(file => ({ file, title:file.name.replace(/\.pdf$/i, '') }));
        $("referencePending").innerHTML = referenceFiles.map((item, index) => '<label>タイトル<input data-reference-title="'+index+'" value="'+escapeAttr(item.title)+'"></label>').join('');
      };
      $("referenceFiles").addEventListener('change', e => setFiles(e.target.files));
      ['dragenter', 'dragover'].forEach(name => drop.addEventListener(name, e => { e.preventDefault(); drop.classList.add('dragging'); }));
      ['dragleave', 'drop'].forEach(name => drop.addEventListener(name, e => { e.preventDefault(); drop.classList.remove('dragging'); }));
      drop.addEventListener('drop', e => setFiles(e.dataTransfer.files));
      $("referenceUpload").addEventListener('click', async () => {
        const status = $("referenceStatus");
        const category = $("referenceCategory").value.trim();
        const event = Number($("referenceEvent").value);
        if (!referenceFiles.length || !category || !Number.isInteger(event) || event < 1 || event > 999) { status.textContent = 'PDF、回、分類を入力してください。'; return; }
        for (const [index, item] of referenceFiles.entries()) {
          const title = document.querySelector('[data-reference-title="'+index+'"]').value.trim();
          if (!title || item.file.size > 1024*1024 || !item.file.name.toLowerCase().endsWith('.pdf')) { status.textContent = 'タイトルとPDF（1件1MB以下）を確認してください。'; return; }
        }
        $("referenceUpload").disabled = true;
        try {
          while (referenceFiles.length) {
            const item = referenceFiles[0];
            const titleInput = $("referencePending").querySelector('[data-reference-title]');
            const form = new FormData();
            form.append('file', item.file); form.append('event_number', String(event)); form.append('category', category); form.append('title', titleInput.value.trim());
            const response = await fetch('/api/reference-uploads', { method:'POST', body:form });
            if (!response.ok) { const error = await response.json(); throw new Error(error.error || '登録できませんでした'); }
            referenceFiles.shift(); titleInput.parentElement.remove();
          }
          $("referenceFiles").value = '';
          status.textContent = '登録しました。';
          await loadReferenceUploads();
        } catch (error) { status.textContent = error.message || '登録できませんでした。'; }
        finally { $("referenceUpload").disabled = false; }
      });
    }

    function updateRecruitmentBadge(posts) {
      const count = posts.filter(post => !Number(post.closed)).length;
      const badge = $('recruitmentBadge');
      badge.textContent = String(count);
      badge.hidden = count === 0;
    }

    async function refreshRecruitmentBadge() {
      try {
        const response = await fetch('/api/recruitment');
        if (response.ok) updateRecruitmentBadge(await response.json());
      } catch (error) { console.error('募集件数を読み込めませんでした', error); }
    }

    async function loadRecruitment() {
      const response = await fetch('/api/recruitment');
      if (!response.ok) throw new Error('募集を読み込めませんでした');
      const posts = await response.json();
      updateRecruitmentBadge(posts);
      $('recruitmentList').innerHTML = posts.length ? posts.map(post =>
        '<div class="card" data-recruitment-id="'+Number(post.id)+'"><label>部署<input data-recruitment-department maxlength="100" value="'+escapeAttr(post.department || '')+'"></label><label>内容<textarea data-recruitment-content rows="3" maxlength="2000">'+escapeText(post.content)+'</textarea></label>'
        +'<div class="row"><span>'+(post.closed ? '募集終了' : '募集中')+'</span><button type="button" class="secondary" data-recruitment-save>変更を保存</button><button type="button" class="secondary" data-recruitment-toggle="'+(post.closed ? '0' : '1')+'">'+(post.closed ? '募集を再開' : '募集を終了')+'</button><button type="button" class="danger" data-recruitment-delete>削除</button></div></div>'
      ).join('') : '<div class="muted">募集はありません。</div>';
    }

    function bindRecruitment() {
      $('recruitmentForm').addEventListener('submit', async e => {
        e.preventDefault();
        const content = $('recruitmentContent').value.trim();
        const department = $('recruitmentDepartment').value.trim();
        if (!content) return;
        const response = await fetch('/api/recruitment', { method:'POST', headers:{ 'content-type':'application/json' }, body:JSON.stringify({ department, content }) });
        if (!response.ok) return alert('募集を掲載できませんでした');
        $('recruitmentContent').value = '';
        $('recruitmentDepartment').value = '';
        await loadRecruitment();
      });
      $('recruitmentList').addEventListener('click', async e => {
        const button = e.target.closest('[data-recruitment-save], [data-recruitment-toggle], [data-recruitment-delete]');
        if (!button) return;
        const card = button.closest('[data-recruitment-id]');
        if (button.hasAttribute('data-recruitment-delete')) {
          if (!await confirmAction('この募集を削除しますか？')) return;
          button.disabled = true;
          try {
            const response = await fetch('/api/recruitment/'+encodeURIComponent(card.dataset.recruitmentId), { method:'DELETE' });
            if (!response.ok) { alert('募集を削除できませんでした'); return; }
            await loadRecruitment();
          } catch { alert('募集を削除できませんでした'); }
          finally { button.disabled = false; }
          return;
        }
        const content = card.querySelector('[data-recruitment-content]').value.trim();
        const department = card.querySelector('[data-recruitment-department]').value.trim();
        if (!content) return alert('募集内容を入力してください');
        const toggle = card.querySelector('[data-recruitment-toggle]');
        const closed = button.hasAttribute('data-recruitment-toggle') ? Number(toggle.dataset.recruitmentToggle) : 1 - Number(toggle.dataset.recruitmentToggle);
        const response = await fetch('/api/recruitment', { method:'POST', headers:{ 'content-type':'application/json' }, body:JSON.stringify({ id:Number(card.dataset.recruitmentId), department, content, closed }) });
        if (!response.ok) return alert('募集を保存できませんでした');
        await loadRecruitment();
      });
    }

    function renderReferenceList() {
      if (!$("referenceList")) return;
      const groups = referenceDocuments.reduce((acc, doc) => {
        const key = doc.eventKey;
        if (!acc[key]) acc[key] = { label: doc.eventLabel, year: doc.year, docs: [] };
        acc[key].docs.push(doc);
        return acc;
      }, {});
      $("referenceList").innerHTML = Object.entries(groups).sort((a, b) => Number(b[0]) - Number(a[0])).map(([key, group], index) => {
        const rows = group.docs.map(doc => '<tr>'
          +'<td class="medium">'+escapeText(doc.category)+'</td>'
          +'<td><a class="reference-title-link" href="'+escapeAttr(doc.href)+'" target="_blank" rel="noopener">'+escapeText(doc.title)+'</a></td>'
          +'</tr>').join("");
        return '<div class="reference-group '+(index === 0 ? 'open' : '')+'" data-reference-group="'+escapeAttr(key)+'">'
          +'<button type="button" class="reference-group-toggle" data-reference-toggle="'+escapeAttr(key)+'"><span>'+escapeText(group.label)+'（'+escapeText(group.year)+'）</span><span>'+group.docs.length+'件</span></button>'
          +'<div class="reference-group-body"><div class="table-wrap"><table class="reference-table"><thead><tr><th class="medium">分類</th><th>タイトル</th></tr></thead><tbody>'+rows+'</tbody></table></div></div>'
          +'</div>';
      }).join("");
      document.querySelectorAll("[data-reference-toggle]").forEach(button => button.addEventListener("click", e => {
        const group = document.querySelector('[data-reference-group="'+CSS.escape(e.currentTarget.dataset.referenceToggle)+'"]');
        if (group) group.classList.toggle("open");
      }));
    }

    function detailEnabled(category) {
      return category === "道具" || category === "御神水";
    }

    function arrangementDetailBlock(row, details) {
      if (row.category === "御神水") {
        return '<div class="arrangement-detail-list"><div class="water-detail-head"><span>部署</span><span>御神水<small>2L</small></span><span>御神水<small>500ml</small></span><span>泉</span><span>担当者名</span><span>備考欄</span></div>'+details.map(waterDetailRow).join("")+'<button class="secondary arrangement-add" data-arrangement-add="'+row.id+'">＋明細追加</button></div>';
      }
      return '<div class="arrangement-detail-list">'+details.map(arrangementDetailRow).join("")+'<button class="secondary arrangement-add" data-arrangement-add="'+row.id+'">＋明細追加</button></div>';
    }

    function arrangementNoteInput(row) {
      return '<textarea class="arrangement-note" data-arrangement-field="memo" data-arrangement-id="'+row.id+'" rows="2" placeholder="備考欄(金額等)">'+escapeText(row.memo || '')+'</textarea>';
    }

    function arrangementDetailRow(detail) {
      return '<div class="arrangement-detail-row" data-arrangement-detail-row="'+detail.id+'">'
        +'<input data-arrangement-detail-field="name" data-arrangement-detail-id="'+detail.id+'" value="'+escapeAttr(detail.name || '')+'" placeholder="明細名">'
        +'<span class="arrangement-quantity-wrap"><input type="text" inputmode="numeric" pattern="[0-9]*" data-arrangement-detail-field="quantity" data-arrangement-detail-id="'+detail.id+'" value="'+(Number(detail.quantity || 0) || '')+'"><span class="arrangement-detail-unit">'+escapeText(detail.unit || '')+'</span></span>'
        +'<input data-arrangement-detail-field="handler" data-arrangement-detail-id="'+detail.id+'" value="'+escapeAttr(detail.handler || '')+'" placeholder="氏名">'
        +'<textarea data-arrangement-detail-field="memo" data-arrangement-detail-id="'+detail.id+'" rows="1" placeholder="備考欄">'+escapeText(detail.memo || '')+'</textarea>'
        +'</div>';
    }

    function waterDetailRow(detail) {
      return '<div class="water-detail-row" data-arrangement-detail-row="'+detail.id+'">'
        +'<input data-arrangement-detail-field="name" data-arrangement-detail-id="'+detail.id+'" value="'+escapeAttr(detail.name || '')+'" placeholder="部署名を入力">'
        +waterQuantityInput(detail, "quantity")
        +waterQuantityInput(detail, "quantity_500ml")
        +waterQuantityInput(detail, "quantity_izumi")
        +'<input data-arrangement-detail-field="handler" data-arrangement-detail-id="'+detail.id+'" value="'+escapeAttr(detail.handler || '')+'" placeholder="氏名">'
        +'<textarea data-arrangement-detail-field="memo" data-arrangement-detail-id="'+detail.id+'" rows="1" placeholder="備考欄">'+escapeText(detail.memo || '')+'</textarea>'
        +'</div>';
    }

    function waterQuantityInput(detail, key) {
      return '<span class="arrangement-quantity-wrap"><input type="text" inputmode="numeric" pattern="[0-9]*" data-arrangement-detail-field="'+key+'" data-arrangement-detail-id="'+detail.id+'" value="'+(Number(detail[key] || 0) || '')+'"><span class="arrangement-detail-unit">箱</span></span>';
    }

    function arrangementDateDisplay(value) {
      const text = String(value || "").trim();
      const iso = text.match(/^2027-(\d{2})-(\d{2})$/);
      if (iso) return iso[1] + "/" + iso[2];
      const slash = text.match(/^(\d{1,2})\/(\d{1,2})$/);
      if (slash) return slash[1].padStart(2, "0") + "/" + slash[2].padStart(2, "0");
      return text;
    }

    function arrangementDateValue(value) {
      const text = String(value || "").trim();
      if (!text) return "";
      if (/^2027-\d{2}-\d{2}$/.test(text)) return text;
      const slash = text.match(/^(\d{1,2})\/(\d{1,2})$/);
      if (!slash) return text;
      return "2027-" + slash[1].padStart(2, "0") + "-" + slash[2].padStart(2, "0");
    }

    function arrangementPayload(id) {
      const payload = { id:Number(id) };
      document.querySelectorAll('[data-arrangement-id="'+CSS.escape(String(id))+'"]').forEach(input => {
        const field = input.dataset.arrangementField;
        payload[field] = field === "arranged_on" || field === "received_on"
          ? arrangementDateValue(input.value)
          : input.value;
      });
      return payload;
    }

    async function saveArrangementInput(e) {
      const id = e.target.dataset.arrangementId;
      const res = await fetch("/api/arrangements", { method:"POST", headers:{ "content-type":"application/json" }, body: JSON.stringify(arrangementPayload(id)) });
      if (!res.ok) alert((await res.json()).error || "保存できませんでした");
      await loadArrangements();
      renderArrangementList();
    }

    function arrangementDetailPayload(id) {
      const detail = arrangementDetails.find(row => Number(row.id) === Number(id)) || {};
      const payload = { id:Number(id), arrangement_id:Number(detail.arrangement_id || 0) };
      document.querySelectorAll('[data-arrangement-detail-id="'+CSS.escape(String(id))+'"]').forEach(input => {
        payload[input.dataset.arrangementDetailField] = input.value;
      });
      return payload;
    }

    async function saveArrangementDetailInput(e) {
      const id = e.target.dataset.arrangementDetailId;
      const res = await fetch("/api/arrangement-details", { method:"POST", headers:{ "content-type":"application/json" }, body: JSON.stringify(arrangementDetailPayload(id)) });
      if (!res.ok) alert((await res.json()).error || "保存できませんでした");
      await loadArrangements();
      renderArrangementList();
    }

    async function addArrangementDetail(e) {
      const arrangementId = Number(e.target.dataset.arrangementAdd || 0);
      const arrangement = arrangements.find(row => Number(row.id) === arrangementId);
      const res = await fetch("/api/arrangement-details", { method:"POST", headers:{ "content-type":"application/json" }, body: JSON.stringify({ arrangement_id: arrangementId, name: arrangement?.category === "御神水" ? "" : "追加明細", unit: arrangement?.category === "御神水" ? "箱" : "" }) });
      if (!res.ok) alert((await res.json()).error || "追加できませんでした");
      await loadArrangements();
      renderArrangementList();
    }

    async function addArrangementCategory() {
      const res = await fetch("/api/arrangements", { method:"POST", headers:{ "content-type":"application/json" }, body: JSON.stringify({ category: "" }) });
      if (!res.ok) alert((await res.json()).error || "追加できませんでした");
      await loadArrangements();
      renderArrangementList();
    }

    function renderAggregationList() {
      if (!$("aggregationList")) return;
      const editableId = aggregationEditableDenokaiId();
      const admin = isAggregationAdmin();
      $("aggregationMode").textContent = admin
        ? "管理者モード：すべての伝道会を編集できます"
        : "通常モード：選択した伝道会のみ入力できます";
      const activeView = activeAggregationView();
      const groupHeader = '<tr><th rowspan="2"><span class="aggregation-denokai-head"><span>伝道会名</span><span>壇数</span></span></th>'+aggregationGroups.map((group, i) => '<th class="aggregation-group '+aggregationBandClass(i)+'" colspan="'+group.items.length+'">'+group.label+'</th>').join("")+'</tr>';
      const itemHeader = '<tr>'+aggregationColumnItems().map(({ group, item }) => '<th class="aggregation-subhead '+aggregationBandClass(aggregationGroups.indexOf(group))+'">'+item[1]+'</th>').join("")+'</tr>';
      const rows = master.denokai.map(d => {
        const canEdit = admin || Number(d.id) === editableId;
        const cells = aggregationColumnItems().map(({ group, item }) => {
          const band = aggregationBandClass(aggregationGroups.indexOf(group));
          if (item[2] === "rate") return '<td class="'+band+' aggregation-rate">'+aggregationRate(d.id, item[3], item[4])+'</td>';
          if (item[2] === "sum" || item[2] === "computed" || item[2] === "fixed") return '<td class="'+band+'">'+aggregationDisplayValue(item, aggregationComputedValue(d.id, item[0]))+'</td>';
          const value = aggregationValue(d.id, item[0]);
          const locked = isVariableTargetLocked(d.id, item[0]);
          const itemCanEdit = (canEdit && item[2] !== "admin" && !locked) || (admin && item[2] === "admin");
          const lockText = locked ? '<span class="target-locked">変更不可</span>' : '';
          return '<td class="'+band+'"><span class="aggregation-number-wrap"><input class="aggregation-number" type="text" inputmode="numeric" pattern="[0-9]*" value="'+(value ? value : '')+'" data-previous-value="'+value+'" data-aggregation-denokai="'+d.id+'" data-aggregation-key="'+item[0]+'" '+(itemCanEdit ? '' : 'disabled')+'>'+lockText+'</span></td>';
        }).join("");
        return '<tr><td><b class="aggregation-denokai-cell"><span class="aggregation-denokai-name">'+denokaiLabel(d.name)+'</span><span class="aggregation-altar-count">'+aggregationValue(d.id, "active_altars")+'</span></b></td>'+cells+'</tr>';
      }).join("");
      const totalCells = aggregationColumnItems().map(({ group, item }) => {
        const band = aggregationBandClass(aggregationGroups.indexOf(group));
        if (item[2] === "rate") {
          const target = master.denokai.reduce((sum, d) => sum + aggregationValue(d.id, item[3]), 0);
          const total = master.denokai.reduce((sum, d) => sum + aggregationComputedValue(d.id, item[4]), 0);
          return '<td class="'+band+' aggregation-rate">'+(target ? Math.round(total / target * 100) : 0)+'%</td>';
        }
        return '<td class="'+band+'">'+aggregationDisplayValue(item, aggregationTotalValue(item))+'</td>';
      }).join("");
      const tabs = '<div class="tabs aggregation-subtabs"><button class="tab '+(activeView === "denokai" ? "active" : "")+'" data-aggregation-view="denokai">伝道会別集計</button><button class="tab '+(activeView === "daily" ? "active" : "")+'" data-aggregation-view="daily">毎日集計</button></div>';
      const denokaiPanel = '<div class="aggregation-panel '+(activeView === "denokai" ? "active" : "")+'" data-aggregation-panel="denokai"><div class="table-wrap"><table class="aggregation-table"><thead>'+groupHeader+itemHeader+'</thead><tbody>'+rows+'</tbody><tfoot><tr class="aggregation-total"><th>合計</th>'+totalCells+'</tr></tfoot></table></div></div>';
      const dailyPanel = '<div class="aggregation-panel '+(activeView === "daily" ? "active" : "")+'" data-aggregation-panel="daily">'+renderDailyAggregationSummary()+'</div>';
      $("aggregationList").innerHTML = aggregationPrintTitle() + tabs + denokaiPanel + dailyPanel;
      document.querySelectorAll("[data-aggregation-view]").forEach(tab => tab.addEventListener("click", e => {
        localStorage.setItem("goma.activeAggregationView", e.target.dataset.aggregationView);
        renderAggregationList();
      }));
      document.querySelectorAll("[data-aggregation-key]").forEach(input => input.addEventListener("change", validateAggregationInput));
    }

    function activeAggregationView() {
      return localStorage.getItem("goma.activeAggregationView") === "daily" ? "daily" : "denokai";
    }

    function aggregationPrintTitle() {
      return '<div class="aggregation-print-title"><div></div><div class="aggregation-print-title-main">第32回八大明王護摩供集計表</div><div class="aggregation-print-date">'+escapeText(todaySlash())+'</div></div>';
    }

    function aggregationTotalValue(item) {
      if (item[0] === "goma_combined_remaining") {
        const target = master.denokai.reduce((sum, d) => sum + aggregationValue(d.id, "goma_combined_target"), 0);
        const total = master.denokai.reduce((sum, d) => sum + aggregationComputedValue(d.id, "goma_combined_total"), 0);
        return Math.max(0, target - total);
      }
      return master.denokai.reduce((sum, d) => sum + aggregationComputedValue(d.id, item[0]), 0);
    }

    function aggregationDisplayValue(item, value) {
      const formatted = Number(value || 0).toLocaleString();
      return item[0] === "hachidai_target" ? "(" + formatted + ")" : formatted;
    }

    function todaySlash() {
      const date = new Date();
      const year = date.getFullYear();
      const month = String(date.getMonth() + 1).padStart(2, "0");
      const day = String(date.getDate()).padStart(2, "0");
      return year + "/" + month + "/" + day;
    }

    function aggregationBandClass(index) {
      return index % 2 === 0 ? "aggregation-band-b" : "aggregation-band-a";
    }

    function aggregationUnit(key) {
      if (key.includes("rate")) return "";
      if (key.includes("tokudo")) return "人";
      if (key.includes("myouou_fuda")) return "体";
      if (key.includes("shouzai_dama")) return "組";
      if (key.includes("fuda")) return "枚";
      if (key.includes("water")) return "箱";
      return "本";
    }

    function validateAggregationInput(e) {
      const input = e.target;
      const previous = Number(input.dataset.previousValue || 0);
      const cleaned = String(input.value || "").replace(/[^\d]/g, "");
      const next = Number(cleaned || 0);
      if (next < previous) {
        alert("前回より多い数を入れてください");
        input.value = previous;
        return;
      }
      aggregationEntries[input.dataset.aggregationDenokai + ":" + input.dataset.aggregationKey] = next;
      renderAggregationList();
    }

    function aggregationSum(key) {
      return master.denokai.reduce((sum, d) => sum + aggregationComputedValue(d.id, key), 0);
    }

    function renderTempleSummary() {
      const headers = templeSummaryColumns.map(col => '<th>'+col.label+'</th>').join("");
      const targets = templeSummaryColumns.map(col => '<td><span class="temple-value">'+aggregationSum(col.target).toLocaleString()+'</span><span class="temple-unit">'+col.unit+'</span></td>').join("");
      const totals = templeSummaryColumns.map(col => '<td><span class="temple-value">'+aggregationSum(col.total).toLocaleString()+'</span><span class="temple-unit">'+col.unit+'</span></td>').join("");
      return '<div class="temple-summary"><h3>寺提出用プレビュー</h3><div class="table-wrap"><table><thead><tr class="temple-heading"><th class="medium">区分</th>'+headers+'</tr></thead><tbody><tr class="temple-target"><th>目標</th>'+targets+'</tr><tr><th>最終</th>'+totals+'</tr></tbody></table></div></div>';
    }

    function renderDailyAggregationSummary() {
      const headers = templeSummaryColumns.map(col => '<th>'+escapeText(col.label)+'</th>').join("");
      const targetCells = templeSummaryColumns.map(col => dailyAggregationCell(aggregationSum(col.target), col.unit)).join("");
      const totalCells = templeSummaryColumns.map(col => dailyAggregationCell(aggregationSum(col.total), col.unit)).join("");
      return '<div class="daily-summary">'
        +'<div class="daily-summary-title">〜第32回八大明王護摩供　集計表〜　報告数は累計数です</div>'
        +'<div class="daily-summary-meta"><div>聖院名：聖明王院</div><div>ご担当者名：</div><div>電話番号：</div></div>'
        +'<div class="table-wrap"><table class="daily-summary-table"><thead><tr><th></th>'+headers+'</tr></thead><tbody>'
        +'<tr><th>目標</th>'+targetCells+'</tr>'
        +'<tr><th>現在</th>'+totalCells+'</tr>'
        +'</tbody></table></div>'
        +'<div class="daily-summary-note">※水は種類を問わず、箱数で記入</div>'
        +'</div>';
    }

    function dailyAggregationCell(value, unit) {
      return '<td><span class="daily-summary-number">'+Number(value || 0).toLocaleString()+'</span><span class="daily-summary-unit">'+escapeText(unit)+'</span></td>';
    }

    async function saveAggregation() {
      const entriesToSave = Array.from(document.querySelectorAll("[data-aggregation-key]:not([disabled])")).map(input => ({
        denokai_id: Number(input.dataset.aggregationDenokai),
        item_key: input.dataset.aggregationKey,
        value: Number(input.value || 0)
      }));
      const res = await fetch("/api/aggregation-entries", { method:"POST", headers:{ "content-type":"application/json" }, body: JSON.stringify({ entries: entriesToSave }) });
      if (!res.ok) return alert("集計を保存できませんでした");
      await loadAggregationEntries();
      renderAggregationList();
      alert("保存しました");
    }

    function renderShuttleList() {
      const blocks = [
        ["前日 迎え", "previous_day", "shuttle_outbound_time_label"],
        ["前日 送り", "previous_day", "shuttle_return_time_label"],
        ["当日 迎え", "event_day", "shuttle_outbound_time_label"],
        ["当日 送り", "event_day", "shuttle_return_time_label"]
      ].map(([title, period, field]) => shuttleBlock(title, period, field)).join("");
      $("shuttleList").innerHTML = '<div class="shuttle-grid">'+blocks+'</div>';
    }

    function renderParkingList() {
      if (!$("parkingList")) return;
      renderParkingTabs();
      $("parkingList").innerHTML = '<div class="parking-grid">'
        + parkingBlock("前日", "previous_day")
        + parkingBlock("当日", "event_day")
        + '</div>';
      renderParkingAssignList();
      renderParkingGroupList();
      document.querySelectorAll("[data-parking-field]").forEach(input => input.addEventListener("change", saveParkingDraft));
    }

    function bindParkingTabs() {
      document.querySelectorAll("[data-parking-view]").forEach(tab => tab.addEventListener("click", e => {
        activeParkingView = e.currentTarget.dataset.parkingView;
        localStorage.setItem("goma.activeParkingView", activeParkingView);
        renderParkingTabs();
        if (activeParkingView === "groups") renderParkingGroupList();
      }));
      renderParkingTabs();
    }

    function renderParkingTabs() {
      document.querySelectorAll("[data-parking-view]").forEach(tab => tab.classList.toggle("active", tab.dataset.parkingView === activeParkingView));
      $("parkingDriversPanel")?.classList.toggle("active", activeParkingView === "drivers");
      $("parkingAssignPanel")?.classList.toggle("active", activeParkingView === "assign");
      $("parkingGroupsPanel")?.classList.toggle("active", activeParkingView === "groups");
    }

    function parkingBlock(title, period) {
      const people = parkingDrivers(period);
      const rows = people.map(p => {
        const e = entryOf(p, period);
        const draft = parkingDraft(period, p.id);
        return '<tr>'
          + '<td>'+parkingPlaceSelect(period, p.id, draft.place || "")+'</td>'
          + '<td>'+denokaiLabel(p.denokai_name)+'</td>'
          + '<td>'+escapeText(p.name)+'</td>'
          + '<td>'+escapeText(e.hotel_name || "")+'</td>'
          + '<td>'+escapeText(e.parking_place || e.car_role || "")+'</td>'
          + '<td><input data-parking-field="note" data-parking-period="'+period+'" data-parking-participant="'+p.id+'" value="'+escapeAttr(draft.note || "")+'" placeholder="備考"></td>'
          + '</tr>';
      }).join("") || '<tr><td colspan="6" class="muted">該当なし</td></tr>';
      return '<div class="print-group"><h3>'+title+' ドライバー：'+people.length+'名</h3><div class="table-wrap compact-table"><table class="parking-table"><thead><tr><th class="parking-place-col">駐車場</th><th class="parking-denokai-col">伝道会</th><th class="parking-name-col">氏名</th><th class="parking-hotel-col">宿泊ホテル</th><th>車両・駐車場メモ</th><th>備考</th></tr></thead><tbody>'+rows+'</tbody></table></div></div>';
    }

    function parkingDrivers(period) {
      return participants
        .filter(p => {
          const e = entryOf(p, period);
          return e.participates && e.transport === "driver";
        })
        .sort((a, b) => denokaiOrder(a.denokai_name) - denokaiOrder(b.denokai_name) || String(a.name || "").localeCompare(String(b.name || ""), "ja"));
    }

    function parkingPlaces() {
      return ["①", "②", "③", "④", "⑤", "⑥"];
    }

    function parkingKey(period, participantId) {
      return period + ":" + participantId;
    }

    function parkingDraft(period, participantId) {
      return parkingAssignments[parkingKey(period, participantId)] || {};
    }

    function parkingPlaceSelect(period, participantId, value) {
      const options = ['<option value="">未割当</option>'].concat(parkingPlaces().map(place => '<option value="'+escapeAttr(place)+'" '+(place === value ? "selected" : "")+'>'+escapeText(place)+'</option>'));
      return '<select data-parking-field="place" data-parking-period="'+period+'" data-parking-participant="'+participantId+'">'+options.join("")+'</select>';
    }

    function saveParkingDraft(e) {
      const input = e.target;
      const key = parkingKey(input.dataset.parkingPeriod, input.dataset.parkingParticipant);
      const current = parkingAssignments[key] || {};
      current[input.dataset.parkingField] = input.value || "";
      parkingAssignments[key] = current;
      localStorage.setItem("goma.parkingAssignments", JSON.stringify(parkingAssignments));
      renderParkingAssignList();
      renderParkingGroupList();
    }

    function renderParkingAssignList() {
      if (!$("parkingAssignList")) return;
      $("parkingAssignList").innerHTML = '<div class="parking-grid">'
        + parkingAssignBlock("前日", "previous_day")
        + parkingAssignBlock("当日", "event_day")
        + '</div>';
      bindParkingDrag();
      document.querySelectorAll("[data-parking-assign-select]").forEach(select => select.addEventListener("change", e => {
        assignParking(e.target.dataset.parkingPeriod, e.target.dataset.parkingParticipant, e.target.value);
      }));
    }

    function parkingAssignBlock(title, period) {
      const people = parkingDrivers(period);
      const lanes = ["未割当"].concat(parkingPlaces()).map(place => {
        const groupPeople = people.filter(p => (parkingDraft(period, p.id).place || "未割当") === place);
        const cards = groupPeople.map(p => parkingAssignCard(period, p)).join("") || '<div class="muted">該当なし</div>';
        return '<div class="parking-lane" data-parking-drop="'+escapeAttr(place)+'" data-parking-period="'+period+'"><h4>'+escapeText(place)+'</h4><div class="parking-card-list">'+cards+'</div></div>';
      }).join("");
      return '<div class="parking-assign-day"><h3>'+title+' 駐車場割り振り</h3><div class="parking-assign-board">'+lanes+'</div></div>';
    }

    function parkingAssignCard(period, p) {
      const e = entryOf(p, period);
      const draft = parkingDraft(period, p.id);
      const options = ['<option value="">未割当</option>'].concat(parkingPlaces().map(place => '<option value="'+escapeAttr(place)+'" '+(place === draft.place ? "selected" : "")+'>'+escapeText(place)+'</option>'));
      return '<div class="parking-card" draggable="true" data-parking-card="'+p.id+'" data-parking-period="'+period+'">'
        + '<strong>'+escapeText(p.name)+'</strong>'
        + '<span class="muted">'+denokaiLabel(p.denokai_name)+'</span>'
        + (e.hotel_name ? '<span class="muted">'+escapeText(e.hotel_name)+'</span>' : '')
        + '<select data-parking-assign-select data-parking-period="'+period+'" data-parking-participant="'+p.id+'">'+options.join("")+'</select>'
        + '</div>';
    }

    function bindParkingDrag() {
      document.querySelectorAll("[data-parking-card]").forEach(card => {
        card.addEventListener("dragstart", e => {
          e.dataTransfer.setData("text/plain", JSON.stringify({ period: card.dataset.parkingPeriod, participantId: card.dataset.parkingCard }));
          e.dataTransfer.effectAllowed = "move";
        });
      });
      document.querySelectorAll("[data-parking-drop]").forEach(lane => {
        lane.addEventListener("dragover", e => {
          e.preventDefault();
          lane.classList.add("parking-drop-active");
        });
        lane.addEventListener("dragleave", () => lane.classList.remove("parking-drop-active"));
        lane.addEventListener("drop", e => {
          e.preventDefault();
          lane.classList.remove("parking-drop-active");
          const data = JSON.parse(e.dataTransfer.getData("text/plain") || "{}");
          if (data.period !== lane.dataset.parkingPeriod) return;
          assignParking(data.period, data.participantId, lane.dataset.parkingDrop === "未割当" ? "" : lane.dataset.parkingDrop);
        });
      });
    }

    function assignParking(period, participantId, place) {
      const key = parkingKey(period, participantId);
      const current = parkingAssignments[key] || {};
      current.place = place || "";
      parkingAssignments[key] = current;
      localStorage.setItem("goma.parkingAssignments", JSON.stringify(parkingAssignments));
      renderParkingList();
    }

    function renderParkingGroupList() {
      if (!$("parkingGroupList")) return;
      $("parkingGroupList").innerHTML = '<div class="parking-grid">'
        + parkingGroupBlock("前日", "previous_day")
        + parkingGroupBlock("当日", "event_day")
        + '</div>';
    }

    function parkingGroupBlock(title, period) {
      const people = parkingDrivers(period);
      const places = parkingPlaces().concat(["未割当"]);
      const rows = places.map(place => {
        const groupPeople = people.filter(p => (parkingDraft(period, p.id).place || "未割当") === place);
        const body = groupPeople.length ? groupPeople.map(p => {
          const e = entryOf(p, period);
          const draft = parkingDraft(period, p.id);
          return '<tr><td>'+denokaiLabel(p.denokai_name)+'</td><td>'+escapeText(p.name)+'</td><td>'+escapeText(e.hotel_name || "")+'</td><td>'+escapeText(e.parking_place || e.car_role || "")+'</td><td>'+escapeText(draft.note || "")+'</td></tr>';
        }).join("") : '<tr><td colspan="5" class="muted">該当なし</td></tr>';
        return '<tr class="parking-group-row"><th colspan="5">'+escapeText(place)+' 駐車場</th></tr>'+body;
      }).join("");
      return '<div class="print-group"><h3>'+title+' 駐車場別名簿</h3><div class="table-wrap compact-table"><table class="parking-table"><thead><tr><th class="parking-denokai-col">伝道会</th><th class="parking-name-col">氏名</th><th class="parking-hotel-col">宿泊ホテル</th><th>車両・駐車場メモ</th><th>備考</th></tr></thead><tbody>'+rows+'</tbody></table></div></div>';
    }

    function denokaiOrder(name) {
      const row = master.denokai.find(d => d.name === name);
      return Number(row?.sort_order || row?.id || 999);
    }

    function renderReceptionList() {
      $("receptionList").innerHTML = '<div class="reception-grid">'+["previous_day", "event_day"].map(period => receptionDayBlock(period)).join("")+'</div>';
    }

    function receptionDayBlock(period) {
      const people = participants.filter(p => entryOf(p, period).participates);
      const total = people.length + externalReceptionCount(period);
      return '<div class="reception-day"><h3>'+jp[period]+'：'+total+'名</h3><div class="reception-list">'+receptionGroups(people, period)+'</div></div>';
    }

    function receptionGroups(people, period) {
      const internal = master.denokai.flatMap(d => {
        const names = people.filter(p => p.denokai_name === d.name);
        if (!names.length) return [];
        return '<div class="reception-group"><div class="reception-group-title"><span>'+denokaiLabel(d.name)+'</span><span class="reception-count">'+names.length+'名</span></div>'+names.map(p => '<div class="reception-name"><span>'+escapeText(p.name)+'</span><span class="reception-check"></span></div>').join("")+'</div>';
      });
      const externalField = period === "previous_day" ? "previous_participants" : "event_participants";
      const external = externalParticipation
        .filter(row => Number(row[externalField] || 0) > 0)
        .map(row => '<div class="reception-group external-summary-row"><div class="reception-group-title"><span>'+externalDenokaiShortLabel(row.denokai_name)+'</span><span class="reception-count">'+Number(row[externalField] || 0)+'名</span></div><div class="reception-name"><span>個人名確認中</span><span class="reception-check"></span></div></div>');
      return internal.concat(external).join("") || '<div class="muted">該当なし</div>';
    }

    function externalReceptionCount(period) {
      const field = period === "previous_day" ? "previous_participants" : "event_participants";
      return externalParticipation.reduce((sum, row) => sum + Number(row[field] || 0), 0);
    }

    function shuttleBlock(title, period, field) {
      const people = participants.filter(p => {
        const e = entryOf(p, period);
        return e.participates && e.transport === "shuttle" && e[field] !== "不要";
      });
      const internalItems = people.map(p => {
        const general = p.requests.some(r => r.period === period && isParticipationOnlyRequest(r));
        return { time: entryOf(p, period)[field] || "時刻未定", name: escapeText(p.name)+'<span class="muted">'+participantDenokaiLabel(p.denokai_name)+'</span>', type: general ? "一般" : "スタッフ" };
      });
      const externalField = period === "previous_day" ? "previous_shuttle" : "event_shuttle";
      const transportField = period === "previous_day" ? "previous_transport" : "event_transport";
      const timeField = period === "previous_day"
        ? (field === "shuttle_outbound_time_label" ? "previous_outbound_time_label" : "previous_return_time_label")
        : (field === "shuttle_outbound_time_label" ? "event_outbound_time_label" : "event_return_time_label");
      const externalItems = externalParticipation
        .filter(row => Number(row[externalField] || 0) > 0 && row[transportField] === "shuttle" && row[timeField] !== "不要")
        .map(row => ({ time: row[timeField] || "時刻未定", name: externalDenokaiShortLabel(row.denokai_name)+' '+Number(row[externalField] || 0)+'名', type: "一般" }));
      const rows = shuttleRowsByTime([...internalItems, ...externalItems]);
      return '<div class="print-group"><h3>'+title+'</h3><div class="table-wrap compact-table shuttle-table"><table><thead><tr><th class="shuttle-timecol">時刻</th><th class="shuttle-namecol">氏名</th><th class="shuttle-typecol">区分</th></tr></thead><tbody>'+rows+'</tbody></table></div></div>';
    }

    function shuttleRowsByTime(items) {
      if (!items.length) return '<tr><td colspan="3" class="muted">該当なし</td></tr>';
      const timeOrder = time => {
        if (time === "終了後") return 98 * 60;
        if (time === "時刻未定") return 99 * 60;
        const match = String(time || "").match(/^(\d{1,2}):(\d{2})/);
        return match ? Number(match[1]) * 60 + Number(match[2]) : 99 * 60;
      };
      const sorted = items.sort((a, b) => timeOrder(a.time) - timeOrder(b.time));
      const groups = [];
      sorted.forEach(item => {
        let group = groups.find(g => g.time === item.time);
        if (!group) groups.push(group = { time: item.time, items: [] });
        group.items.push(item);
      });
      return groups.map(group => group.items.map((item, i) => {
        const count = group.items.reduce((sum, x) => sum + Number(x.count || 1), 0);
        const timeCell = i === 0 ? '<td rowspan="'+group.items.length+'" class="shuttle-timecol">'+escapeText(group.time)+'<br><span class="muted">'+count+'名</span></td>' : '';
        return '<tr>'+timeCell+'<td>'+item.name+'</td><td class="shuttle-typecol">'+item.type+'</td></tr>';
      }).join("")).join("");
    }

    window.deleteParticipant = async (id) => {
      if (!await confirmAction("削除しますか？")) return;
      await fetch("/api/participants/"+id, { method:"DELETE" });
      await loadNariAssignments();
      await loadStaffAssignments();
      await loadList();
      renderPreview(activePreviewPeriod());
    };

    window.editParticipant = (id) => {
      showPage("inputPage");
      const p = participants.find(x => x.id === id);
      $("participantId").value = p.id;
      $("name").value = p.name;
      $("executiveCommittee").checked = !!p.executive_committee;
      const den = master.denokai.find(d => d.name === p.denokai_name);
      if (den) $("denokai").value = den.id;
      entries = entryDefaults();
      dayModes = { previous_day: "", event_day: "" };
      p.entries.forEach(e => entries[e.period] = { ...entries[e.period], ...e, participates: !!e.participates });
      p.requests.forEach(r => {
        if (isParticipationOnlyRequest(r)) dayModes[r.period] = "general";
      });
      ["previous_day", "event_day"].forEach(period => {
        if (entries[period].participates && !dayModes[period]) dayModes[period] = "staff";
      });
      renderPeriodForms();
      p.requests.forEach(r => {
        const box = document.querySelector('[data-dept="'+CSS.escape(r.department_key)+'"]');
        if (box) {
          box.checked = true;
          const sub = document.querySelector('[data-sub="'+CSS.escape(r.department_key)+'"]');
          if (sub) sub.style.display = "block";
          const noteInput = document.querySelector('[data-note="'+CSS.escape(r.department_key)+'"]');
          if (noteInput) {
            noteInput.disabled = false;
            noteInput.value = r.note || "";
          }
        }
        if (r.option1) r.option1.split(" / ").forEach(v => {
          const opt = document.querySelector('[data-opt="'+CSS.escape(r.department_key)+'"][data-field="option1"][value="'+CSS.escape(v)+'"]');
          if (opt) opt.checked = true;
        });
        if (r.option2) r.option2.split(" / ").forEach(v => {
          const opt = document.querySelector('[data-opt="'+CSS.escape(r.department_key)+'"][data-field="option2"][value="'+CSS.escape(v)+'"]');
          if (opt) opt.checked = true;
        });
      });
      window.scrollTo({ top:0, behavior:"smooth" });
    };

    function renderPreviewTabs() {
      $("previewTabs").innerHTML = master.periods.map((p, i) => '<button class="tab '+(i===0?'active':'')+'" data-period="'+p.key+'">'+p.label+'</button>').join("");
      document.querySelectorAll("#previewTabs .tab").forEach(t => t.addEventListener("click", e => {
        activatePreviewTab(e.target.dataset.period);
        renderPreview(e.target.dataset.period);
      }));
    }

    function activatePreviewTab(period) {
      const tab = document.querySelector('#previewTabs .tab[data-period="'+CSS.escape(period)+'"]') || document.querySelector('#previewTabs .tab[data-period="preparation"]');
      document.querySelectorAll("#previewTabs .tab").forEach(x => x.classList.remove("active"));
      if (tab) tab.classList.add("active");
      localStorage.setItem("goma.activePreviewPeriod", tab?.dataset.period || "preparation");
      return tab?.dataset.period || "preparation";
    }

    function activePreviewPeriod() {
      return document.querySelector("#previewTabs .tab.active")?.dataset.period || "preparation";
    }

    function renderPreview(period) {
      if (period === "nari") return renderSpecialPreview("鳴り護摩");
      const rows = master.groups.map(g => {
        const deps = master.departments.filter(d => d.period === period && d.group === g.key && !d.special).sort((a,b)=>a.order-b.order);
        return deps.map(d => deptPreviewRow(period, d)).join("");
      }).join("");
      const undecided = period === "previous_day" || period === "event_day" ? undecidedBlock(period) : "";
      $("preview").innerHTML = rows ? '<div class="table-wrap compact-table"><table><thead><tr><th class="medium">部署</th><th class="medium">責任者</th><th>希望者・スタッフ</th></tr></thead><tbody>'+rows+'</tbody></table></div>'+undecided : '<div class="muted">該当なし</div>'+undecided;
      document.querySelectorAll("[data-lead-period]").forEach(input => input.addEventListener("change", saveLeadInput));
      document.querySelectorAll("[data-staff-members]").forEach(input => input.addEventListener("change", saveStaffInput));
    }

    function renderEventRolesHeader() {
      const allowed = ["実行委員長", "副実行委員長", "総務"];
      const roleCards = allowed.map(role => {
        const names = master.roles.filter(r => r.role_name === role).map(r => r.person_name);
        if (role === "総務" && !names.includes("尾ノ上裕美")) names.push("尾ノ上裕美");
        const body = role === "実行委員長" ? escapeText(names.join("、")) : '<div class="event-role-names">'+names.map(name => '<div>'+escapeText(name)+'</div>').join("")+'</div>';
        return '<div class="event-role-card"><div class="event-role-title">'+role+'</div><div>'+body+'</div></div>';
      }).join("");
      const committeeRows = master.denokai.map(d => {
        const names = participants
          .filter(p => p.denokai_name === d.name && Number(p.executive_committee || 0) === 1)
          .map(p => escapeText(p.name));
        const body = names.length ? names.join("、") : '<span class="committee-missing">未登録</span>';
        return '<div class="committee-item"><span class="committee-denokai">'+denokaiLabel(d.name)+'</span><span>'+body+'</span></div>';
      }).join("");
      const committeeCard = '<div class="event-role-card committee-card"><div class="event-role-title">実行委員</div><div class="committee-list">'+committeeRows+'</div></div>';
      $("eventRolesHeader").innerHTML = roleCards + committeeCard;
    }

    function deptPreviewRow(period, d) {
      const rows = [];
      participants.forEach(p => p.requests.filter(r => r.period === period && r.department_key === d.key).forEach(r => rows.push(staffRequestDisplayText(p, r, d))));
      const lead = departmentLeads[period + ":" + d.key] || "";
      const leadInput = '<input class="lead-input" data-lead-period="'+period+'" data-lead-key="'+d.key+'" value="'+escapeAttr(lead)+'" placeholder="責任者">';
      const key = period + ":" + d.key;
      const saved = staffAssignments[key];
      const candidates = participants.filter(p => p.requests.some(r => r.period === period && r.department_key === d.key));
      const candidateIds = candidates.map(p => Number(p.id));
      const memberIds = saved
        ? [...new Set([...saved.participant_ids.map(Number).filter(id => candidateIds.includes(id)), ...candidateIds])]
        : candidateIds;
      const names = candidates
        .filter(p => memberIds.includes(Number(p.id)))
        .map(p => staffRequestDisplayText(p, p.requests.find(r => r.period === period && r.department_key === d.key), d))
        .join("、");
      const staffInput = '<textarea rows="1" class="staff-members-input" data-staff-members data-staff-period="'+period+'" data-staff-key="'+d.key+'">'+escapeText(names)+'</textarea>';
      return '<tr><td><b>'+d.label+'</b></td><td>'+leadInput+'</td><td>'+staffInput+'</td></tr>';
    }

    function staffRequestDisplayText(p, request, department) {
      const name = participantDisplayNameText(p);
      if (!request) return name;
      if (department.label === "その他") return name + "：" + (String(request.note || "").trim() || "その他");
      if (department.label === "出店") return name + "：" + (String(request.note || "").trim() || "出店");
      return name;
    }

    async function saveLeadInput(e) {
      const input = e.target;
      const body = { period: input.dataset.leadPeriod, department_key: input.dataset.leadKey, leader_name: input.value };
      const res = await fetch("/api/department-leads", { method:"POST", headers:{ "content-type":"application/json" }, body: JSON.stringify(body) });
      if (!res.ok) return alert("責任者を保存できませんでした");
      departmentLeads[body.period + ":" + body.department_key] = body.leader_name;
    }

    async function saveStaffInput(e) {
      const input = e.target;
      const period = input.dataset.staffPeriod;
      const departmentKey = input.dataset.staffKey;
      const candidates = participants.filter(p => p.requests.some(r => r.period === period && r.department_key === departmentKey));
      const participantIds = candidates
        .filter(p => String(input.value || "").includes(String(p.name || "")))
        .map(p => Number(p.id));
      const body = { period, department_key: departmentKey, participant_ids: participantIds, note: "" };
      const res = await fetch("/api/staff-assignments", { method:"POST", headers:{ "content-type":"application/json" }, body: JSON.stringify(body) });
      if (!res.ok) return alert("スタッフ欄を保存できませんでした");
      staffAssignments[body.period + ":" + body.department_key] = { participant_ids: body.participant_ids, note: body.note };
    }

    function renderSpecialPreview(label) {
      const rows = [];
      participants.forEach(p => p.requests.filter(r => isDepartmentKeyForLabel(r.department_key, label)).forEach(r => rows.push('<tr><td>'+escapeText(jp[r.period] || r.period)+'</td><td>'+escapeText(p.name)+'</td><td>'+denokaiLabel(p.denokai_name)+'</td><td>'+escapeText(r.option1 || "")+'</td><td>'+escapeText(r.option2 || "")+'</td></tr>')));
      $("preview").innerHTML = rows.length ? '<div class="table-wrap"><table><thead><tr><th>時期</th><th>氏名</th><th>伝道会</th><th>壇</th><th>役目</th></tr></thead><tbody>'+rows.join("")+'</tbody></table></div>' : '<div class="muted">該当なし</div>';
    }

    function undecidedBlock(period) {
      const rows = [];
      participants.forEach(p => p.requests.filter(r => r.period === period && isUndecidedRequest(r)).forEach(() => {
        rows.push('<tr><td><button type="button" class="copy-name" data-copy="'+escapeAttr(participantDisplayNameText(p))+'">'+participantDisplayNameHtml(p)+'</button></td><td class="actions"><button type="button" class="secondary" data-clear-undecided="'+p.id+'" data-clear-period="'+period+'">解除</button></td></tr>');
      }));
      if (!rows.length) return '<h3>未定</h3><div class="muted">該当なし</div>';
      return '<h3>未定</h3><div class="table-wrap compact-table"><table><thead><tr><th>氏名</th><th class="narrow">操作</th></tr></thead><tbody>'+rows.join("")+'</tbody></table></div>';
    }

    async function clearUndecidedAction(participantId, period) {
      const res = await fetch("/api/participants/clear-undecided", { method:"POST", headers:{ "content-type":"application/json" }, body: JSON.stringify({ participant_id: participantId, period }) });
      if (!res.ok) return alert("解除できませんでした");
      await loadList();
      renderPreview(activePreviewPeriod());
    }

    const ritualMyoNames = ["不動明王", "大威徳明王（東京）", "降三世明王（神奈川）", "軍荼利明王（埼玉）", "大輪明王（静岡）", "金剛夜叉明王（山梨）", "孔雀明王（栃木）", "馬頭明王（群馬）", "愛染明王（茨城）", "無能勝明王（千葉）"];

    function ritualRoleRows(period) {
      if (period === "previous_day") return [
        { key:"主弁", label:"主弁", departmentLabel:"主弁" },
        { key:"MC", label:"MC", departmentLabel:"MC" },
        { key:"アナウンス", label:"アナウンス", departmentLabel:"アナウンス" },
        { key:"儀式員:乾", label:"儀式員(乾)", departmentLabel:"儀式員", option1:"乾", roleClass:"ritual-ken-role" },
        { key:"儀式員:坤", label:"儀式員(坤)", departmentLabel:"儀式員", option1:"坤", roleClass:"ritual-kon-role" }
      ];
      return [
        { key:"主弁", label:"主弁", departmentLabel:"主弁" },
        { key:"MC", label:"MC", departmentLabel:"MC" },
        { key:"アナウンス", label:"アナウンス", departmentLabel:"アナウンス" },
        { key:"三神", label:"三神", departmentLabel:"三神" },
        ...ritualMyoNames.map(name => ({ key:"明王様依代:"+name, label:name, departmentLabel:"明王様依代", option1:name, myo:true })),
        { key:"儀式員:乾", label:"儀式員(乾)", departmentLabel:"儀式員", option1:"乾", roleClass:"ritual-ken-role" },
        { key:"儀式員:坤", label:"儀式員(坤)", departmentLabel:"儀式員", option1:"坤", roleClass:"ritual-kon-role" },
        { key:"弥勒様", label:"弥勒様", departmentLabel:"弥勒様" },
        { key:"恵比寿様", label:"恵比寿様", departmentLabel:"恵比寿様" },
        { key:"獅子舞", label:"獅子舞", departmentLabel:"獅子舞" }
      ];
    }

    function renderRitualPeriodTabs() {
      $("ritualPeriodTabs").innerHTML = ["previous_day", "event_day"].map(period => '<button class="tab '+(period === activeRitualPeriod() ? 'active' : '')+'" data-ritual-period-tab="'+period+'">'+jp[period]+'</button>').join("");
      document.querySelectorAll("[data-ritual-period-tab]").forEach(tab => tab.addEventListener("click", e => {
        localStorage.setItem("goma.activeRitualPeriod", e.target.dataset.ritualPeriodTab);
        renderRitualPeriodTabs();
        renderRitualStaffStandalone();
      }));
    }

    function activeRitualPeriod() {
      return localStorage.getItem("goma.activeRitualPeriod") === "event_day" ? "event_day" : "previous_day";
    }

    function renderRitualStaffStandalone() {
      if (!$("ritualStaffStandalone")) return;
      const period = activeRitualPeriod();
      let myoIndex = 0;
      const rows = ritualRoleRows(period).map(row => {
        if (row.section) return '<tr class="ritual-section-row"><th colspan="3">'+row.section+'</th></tr>';
        if (!row.myo) return ritualStaffRow(period, row, '<td>'+ritualCandidateButtons(period, row)+'</td>');
        myoIndex += 1;
        const candidateCell = myoIndex === 1
          ? '<td rowspan="'+ritualMyoNames.length+'">'+ritualMyoCandidateButtons(period)+'</td>'
          : '';
        return ritualStaffRow(period, row, candidateCell);
      }).join("");
      $("ritualStaffStandalone").innerHTML = '<div class="table-wrap compact-table"><table class="ritual-staff-table"><thead><tr><th class="ritual-role-col">役目</th><th>担当者</th><th>候補者</th></tr></thead><tbody>'+rows+'</tbody></table></div>';
      document.querySelectorAll("[data-ritual-assignment]").forEach(input => input.addEventListener("change", saveRitualInput));
    }

    function ritualStaffRow(period, row, candidateCell) {
      const value = ritualAssignments[period + ":" + row.key] || ritualAssignedNames(period, row);
      const roleClass = row.myo ? "ritual-myo-role" : (row.roleClass || "");
      return '<tr><th class="'+roleClass+'">'+escapeText(row.label)+'</th><td><textarea rows="1" class="ritual-members-input" data-ritual-assignment data-ritual-period="'+period+'" data-ritual-key="'+escapeAttr(row.key)+'">'+escapeText(value)+'</textarea></td>'+candidateCell+'</tr>';
    }

    function ritualAssignedNames(period, row) {
      const names = [];
      participants.forEach(p => p.requests.filter(r => r.period === period && isDepartmentKeyForLabel(r.department_key, row.departmentLabel)).forEach(r => {
        if (row.option1) {
          if (r.option1 !== row.option1) return;
        } else if (r.option1 === "どれでも可" || String(r.option2 || "").split(" / ").includes("どれでも可")) {
          return;
        }
        names.push(participantDisplayNameText(p));
      }));
      return names.join("、");
    }

    function ritualCandidateButtons(period, row) {
      const candidates = [];
      participants.forEach(p => p.requests.filter(r => r.period === period && isDepartmentKeyForLabel(r.department_key, row.departmentLabel)).forEach(r => {
        if (!ritualIsOpenCandidate(r)) return;
        const detail = ritualRequestDetail(r, row);
        candidates.push('<button type="button" class="ritual-candidate" data-copy="'+escapeAttr(participantDisplayNameText(p))+'">'+participantDisplayNameHtml(p)+(detail ? '<span class="ritual-candidate-detail">：'+escapeText(detail)+'</span>' : '')+'</button>');
      }));
      return candidates.length ? '<div class="ritual-candidates">'+candidates.join("")+'</div>' : '<span class="muted">候補なし</span>';
    }

    function ritualMyoCandidateButtons(period) {
      const candidates = [];
      participants.forEach(p => p.requests.filter(r => r.period === period && isDepartmentKeyForLabel(r.department_key, "明王様依代")).forEach(r => {
        if (!ritualIsOpenCandidate(r)) return;
        const detail = ritualRequestDetail(r, { departmentLabel:"明王様依代" });
        candidates.push('<button type="button" class="ritual-candidate" data-copy="'+escapeAttr(participantDisplayNameText(p))+'">'+participantDisplayNameHtml(p)+(detail ? '<span class="ritual-candidate-detail">：'+escapeText(detail)+'</span>' : '')+'</button>');
      }));
      return candidates.length ? '<div class="ritual-candidates">'+candidates.join("")+'</div>' : '<span class="muted">候補なし</span>';
    }

    function ritualIsOpenCandidate(request) {
      return request.option1 === "どれでも可" || String(request.option2 || "").split(" / ").includes("どれでも可");
    }

    function ritualRequestDetail(request, row) {
      if (row.departmentLabel === "明王様依代") return request.option1 && request.option1 !== row.option1 ? request.option1 : "";
      if (row.option1 && request.option1 === row.option1) return "";
      return [request.option1, request.option2, request.note].filter(Boolean).join(" / ");
    }

    async function saveRitualInput(e) {
      const input = e.target;
      const body = { period: input.dataset.ritualPeriod, role_key: input.dataset.ritualKey, names: input.value };
      const res = await fetch("/api/ritual-assignments", { method:"POST", headers:{ "content-type":"application/json" }, body: JSON.stringify(body) });
      if (!res.ok) return alert("儀式スタッフ表を保存できませんでした");
      ritualAssignments[body.period + ":" + body.role_key] = body.names;
    }

    function renderNariStaffTable() {
      return nariStaffTableHtml();
    }

    function renderNariStaffStandalone() {
      $("nariStaffStandalone").innerHTML = nariStaffTableHtml();
      document.querySelectorAll("[data-nari-period]").forEach(input => input.addEventListener("change", saveNariInput));
    }

    function nariStaffTableHtml() {
      const altars = ["木", "火", "土", "金", "水"];
      const roles = ["斎主", "補佐", "霊査"];
      return ["previous_day", "event_day"].map(period => {
        const rows = altars.map(altar => {
          const cells = roles.map(role => nariCell(altar, role, period)).join("");
          return '<tr><th>'+altar+'</th>'+cells+'</tr>';
        }).join("");
        return '<div class="print-group"><h3>'+jp[period]+'</h3><div class="table-wrap compact-table"><table class="nari-table"><thead><tr><th class="narrow">壇</th><th>斎主</th><th>補佐</th><th>霊査</th></tr></thead><tbody>'+rows+'</tbody></table></div>'+nariHopeBlock(period)+'</div>';
      }).join("");
    }

    function nariPeople(altar, role, periodFilter = "") {
      const names = [];
      participants.forEach(p => p.requests.filter(isNariRequest).forEach(r => {
        if (periodFilter && r.period !== periodFilter) return;
        const altarOk = r.option1 === altar;
        const roleValues = String(r.option2 || "").split(" / ");
        const roleOk = roleValues.includes(role);
        if (altarOk && roleOk) names.push(escapeText(p.name)+' <span class="muted">'+participantDenokaiLabel(p.denokai_name)+'</span>');
      }));
      return '<td>'+names.join("、")+'</td>';
    }

    function nariAssignmentFor(period, altar, role) {
      const key = period + ":" + altar + ":" + role;
      return nariAssignments[key];
    }

    function nariSuggestedMemberIds(altar, role, period) {
      const ids = new Set();
      participants.forEach(p => p.requests.filter(r => r.period === period && isNariRequest(r)).forEach(r => {
        const roleValues = String(r.option2 || "").split(" / ");
        if (r.option1 === altar && roleValues.includes(role)) ids.add(Number(p.id));
      }));
      return [...ids];
    }

    function nariCell(altar, role, period) {
      const saved = nariAssignmentFor(period, altar, role);
      const memberIds = saved ? saved.participant_ids : nariSuggestedMemberIds(altar, role, period);
      const value = participants
        .filter(p => memberIds.includes(Number(p.id)))
        .map(participantDisplayNameText)
        .join("、");
      return '<td><textarea class="nari-cell-input" data-nari-period="'+period+'" data-nari-altar="'+altar+'" data-nari-role="'+role+'">'+escapeText(value)+'</textarea></td>';
    }

    function nariParticipantIdsFromText(text) {
      return participants
        .filter(p => String(text || "").includes(String(p.name || "")))
        .map(p => Number(p.id));
    }

    function nariAssignedParticipantIds(period) {
      const ids = new Set();
      Object.entries(nariAssignments).forEach(([key, assignment]) => {
        if (!key.startsWith(period + ":")) return;
        (assignment.participant_ids || []).forEach(id => ids.add(Number(id)));
      });
      return ids;
    }

    async function saveNariAssignment(period, altar, role, participantIds, note) {
      const body = { period, altar, role, participant_ids: participantIds, note };
      const res = await fetch("/api/nari-assignments", { method:"POST", headers:{ "content-type":"application/json" }, body: JSON.stringify(body) });
      if (!res.ok) return alert("鳴り護摩スタッフ表を保存できませんでした");
      nariAssignments[period + ":" + altar + ":" + role] = { participant_ids: participantIds, note };
      await loadList();
      renderNariStaffStandalone();
      renderPreview(activePreviewPeriod());
    }

    function saveNariInput(e) {
      const input = e.target;
      const period = input.dataset.nariPeriod;
      const altar = input.dataset.nariAltar;
      const role = input.dataset.nariRole;
      saveNariAssignment(period, altar, role, nariParticipantIdsFromText(input.value), input.value);
    }

    function nariHopeBlock(period) {
      const rows = [];
      const assignedIds = nariAssignedParticipantIds(period);
      participants.forEach(p => p.requests.filter(r => r.period === period && isNariRequest(r)).forEach(r => {
        if (assignedIds.has(Number(p.id))) return;
        const roleValues = String(r.option2 || "").split(" / ");
        if (r.option1 === "どれでも可" || roleValues.includes("どれでも可")) {
          rows.push('<tr><td><button type="button" class="copy-name" data-copy="'+escapeAttr(participantDisplayNameText(p))+'">'+participantDisplayNameHtml(p)+'</button></td><td>'+escapeText(r.option1 || "")+'</td><td>'+escapeText(r.option2 || "")+'</td></tr>');
        }
      }));
      if (!rows.length) return '<h3>鳴り護摩希望者</h3><div class="muted">該当なし</div>';
      return '<h3>鳴り護摩希望者</h3><div class="table-wrap compact-table"><table><thead><tr><th>氏名</th><th class="medium">壇</th><th class="medium">役目</th></tr></thead><tbody>'+rows.join("")+'</tbody></table></div>';
    }

    function escapeAttr(value) {
      return String(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    }

    function escapeText(value) {
      return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    }

    async function copyText(value) {
      try {
        await navigator.clipboard.writeText(value);
        alert("コピーしました");
      } catch {
        prompt("コピーしてください", value);
      }
    }

    document.addEventListener("click", e => {
      const button = e.target.closest("[data-copy]");
      if (button) copyText(button.dataset.copy || "");
      const clearButton = e.target.closest("[data-clear-undecided]");
      if (clearButton) clearUndecidedAction(clearButton.dataset.clearUndecided, clearButton.dataset.clearPeriod);
      if (e.target.matches("#arrangementPage input")) {
        setTimeout(() => e.target.select(), 0);
      }
    });

    document.addEventListener("focusin", e => {
      if (e.target.matches('input[type="number"], #arrangementPage input')) {
        setTimeout(() => e.target.select(), 0);
      }
    });

    init();
  </script>
</body>
</html>`;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const appPaths = new Set([
      "/",
      "/entry",
      "/external-entry",
      "/denokai-list",
      "/all-denokai-list",
      "/staff-list",
      "/recruitment",
      "/ritual-staff-list",
      "/nari-goma-staff-list",
      "/reception-list",
      "/meal-list",
      "/tea-list",
      "/sendan-tea-list",
      "/shuttle-list",
      "/aggregation",
      "/arrangements",
      "/parking",
      "/general-affairs",
      "/meeting-materials",
      "/report",
      "/references"
    ]);
    if (appPaths.has(url.pathname)) return new Response(appHtml(), { headers: { "content-type": "text/html; charset=utf-8" } });
    if (url.pathname === "/api/recruitment") return recruitment(env.DB, request);
    const recruitmentMatch = url.pathname.match(/^\/api\/recruitment\/(\d+)$/);
    if (recruitmentMatch && request.method === "DELETE") return recruitment(env.DB, request, Number(recruitmentMatch[1]));
    const referenceUploadMatch = url.pathname.match(/^\/api\/reference-uploads(?:\/([0-9a-f-]+))?$/);
    if (referenceUploadMatch) return referenceUploads(env.DB, request, referenceUploadMatch[1] || null);
    const meetingAttachmentMatch = url.pathname.match(/^\/api\/meeting-attachments(?:\/([0-9a-f-]+))?$/);
    if (meetingAttachmentMatch) return meetingAttachments(env.DB, request, meetingAttachmentMatch[1] || null);
    if (url.pathname.startsWith("/reference/") && env.ASSETS) return env.ASSETS.fetch(request);
    if (url.pathname === "/api/master") return json(await getMaster(env.DB));
    if (url.pathname === "/api/download-pdf" && request.method === "POST") return downloadPdf(env, request, await readBody(request));
    if (url.pathname === "/api/master-sync/status" && request.method === "GET") return masterSyncStatus(env.DB);
    if (url.pathname === "/api/master-sync" && request.method === "POST") return syncMasterFellowships(env.DB, env);
    if (url.pathname === "/api/external-counts" && request.method === "GET") return listExternalCounts(env.DB);
    if (url.pathname === "/api/external-counts" && request.method === "POST") return saveExternalCounts(env.DB, await readBody(request));
    if (url.pathname === "/api/aggregation-entries" && request.method === "GET") return listAggregationEntries(env.DB);
    if (url.pathname === "/api/aggregation-entries" && request.method === "POST") return saveAggregationEntries(env.DB, await readBody(request));
    if (url.pathname === "/api/department-leads" && request.method === "GET") return listDepartmentLeads(env.DB);
    if (url.pathname === "/api/department-leads" && request.method === "POST") return saveDepartmentLead(env.DB, await readBody(request));
    if (url.pathname === "/api/nari-assignments" && request.method === "GET") return listNariAssignments(env.DB);
    if (url.pathname === "/api/nari-assignments" && request.method === "POST") return saveNariAssignment(env.DB, await readBody(request));
    if (url.pathname === "/api/staff-assignments" && request.method === "GET") return listStaffAssignments(env.DB);
    if (url.pathname === "/api/staff-assignments" && request.method === "POST") return saveStaffAssignment(env.DB, await readBody(request));
    if (url.pathname === "/api/ritual-assignments" && request.method === "GET") return listRitualAssignments(env.DB);
    if (url.pathname === "/api/ritual-assignments" && request.method === "POST") return saveRitualAssignment(env.DB, await readBody(request));
    if (url.pathname === "/api/meeting-materials" && request.method === "GET") return listMeetingMaterials(env.DB, Number(url.searchParams.get("meeting_id") || 0));
    if (url.pathname === "/api/meetings" && request.method === "POST") return saveMeeting(env.DB, await readBody(request));
    if (url.pathname === "/api/meeting-topics" && request.method === "POST") return saveMeetingTopic(env.DB, await readBody(request));
    if (url.pathname === "/api/meeting-answers" && request.method === "POST") return saveMeetingAnswer(env.DB, await readBody(request));
    if (url.pathname === "/api/general-affairs-tasks" && request.method === "GET") return listMiscTasks(env.DB);
    if (url.pathname === "/api/general-affairs-tasks" && request.method === "POST") return saveMiscTask(env.DB, await readBody(request));
    if (url.pathname === "/api/general-affairs-schedules" && request.method === "GET") return listGeneralAffairsSchedules(env.DB);
    if (url.pathname === "/api/general-affairs-schedules" && request.method === "POST") return saveGeneralAffairsSchedule(env.DB, await readBody(request));
    if (url.pathname === "/api/general-affairs-timetable" && request.method === "GET") return listGeneralAffairsTimetable(env.DB);
    if (url.pathname === "/api/general-affairs-timetable" && request.method === "POST") return saveGeneralAffairsTimetable(env.DB, await readBody(request));
    if (url.pathname === "/api/arrangements" && request.method === "GET") return listArrangements(env.DB);
    if (url.pathname === "/api/arrangements" && request.method === "POST") return saveArrangement(env.DB, await readBody(request));
    if (url.pathname === "/api/arrangement-details" && request.method === "POST") return saveArrangementDetail(env.DB, await readBody(request));
    if (url.pathname === "/api/participants/clear-undecided" && request.method === "POST") return clearUndecided(env.DB, await readBody(request));
    if (url.pathname === "/api/external-participation" && request.method === "GET") return listExternalParticipation(env.DB);
    if (url.pathname === "/api/external-participation" && request.method === "POST") return saveExternalParticipation(env.DB, await readBody(request));
    if (url.pathname === "/api/participants" && request.method === "GET") return json(await listParticipants(env.DB));
    if (url.pathname === "/api/participants" && request.method === "POST") return saveParticipant(env.DB, await readBody(request));
    const extDel = url.pathname.match(/^\/api\/external-participation\/(\d+)$/);
    if (extDel && request.method === "DELETE") return deleteExternalParticipation(env.DB, Number(extDel[1]));
    const topicDel = url.pathname.match(/^\/api\/meeting-topics\/(\d+)$/);
    if (topicDel && request.method === "DELETE") return deleteMeetingTopic(env.DB, Number(topicDel[1]));
    const miscDel = url.pathname.match(/^\/api\/general-affairs-tasks\/(\d+)$/);
    if (miscDel && request.method === "DELETE") return deleteMiscTask(env.DB, Number(miscDel[1]));
    const del = url.pathname.match(/^\/api\/participants\/(\d+)$/);
    if (del && request.method === "DELETE") return deleteParticipant(env.DB, Number(del[1]));
    return new Response("Not found", { status: 404 });
  }
};
