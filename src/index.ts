import { departments, EVENT_DAY, EVENT_NAME, externalSeiinGroups, groups, periods, PREVIOUS_DAY, type PeriodKey } from "./master";

type Env = { DB: D1Database; MASTERS_API_URL: string; BROWSER: BrowserRun };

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

function json(data: unknown, init?: ResponseInit) {
  return new Response(JSON.stringify(data), {
    ...init,
    headers: { "content-type": "application/json; charset=utf-8", ...(init?.headers || {}) }
  });
}

async function readBody(request: Request) {
  return await request.json<Record<string, any>>();
}

async function createPdf(request: Request, env: Env, appPaths: Set<string>) {
  const body = await readBody(request);
  const path = String(body.path || "");
  if (!appPaths.has(path)) return badRequest("PDF出力対象の画面が不正です");

  const response = await env.BROWSER.quickAction("pdf", {
    url: new URL(path, request.url).toString(),
    emulateMediaType: "print",
    gotoOptions: { waitUntil: "networkidle0", timeout: 60_000 },
    pdfOptions: {
      format: "a4",
      printBackground: true,
      preferCSSPageSize: true,
      timeout: 60_000
    }
  });

  if (!response.ok) return response;
  const headers = new Headers(response.headers);
  headers.set("content-disposition", 'attachment; filename="hachidai-myouou-gomaku.pdf"');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function badRequest(message: string) {
  return json({ error: message }, { status: 400 });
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
  const masterApiUrl = new URL("/api/fellowships", env.MASTERS_API_URL).toString();
  const response = await fetch(masterApiUrl);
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
    SELECT period, altar, role, participant_id
    FROM nari_assignment_members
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
  await syncNariAssignmentsToRequests(db, period);
  return json({ ok: true });
}

async function listStaffAssignments(db: D1Database) {
  const rows = await db.prepare(`SELECT period, department_key, note, names AS legacy_names FROM staff_assignments`).all();
  const members = await db.prepare(`SELECT period, department_key, participant_id FROM staff_assignment_members`).all();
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
    .checkgrid { display:grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap:7px; }
    .check { min-height:38px; display:flex; align-items:center; gap:7px; padding:7px 9px; border:1px solid #e1d1e8; border-radius:7px; background:white; font-weight:600; }
    .check input { width:20px; min-height:20px; }
    .other-check { grid-column: span 2; }
    .other-note { flex:1; min-width:120px; min-height:30px; padding:4px 6px; }
    .subopts { grid-column: 1 / -1; padding:8px; border:1px dashed #d7bddf; border-radius:7px; background:#fff; }
    .subopts .row label { font-weight:600; }
    .subopts input { width:auto; min-height:auto; }
    .cards { display:grid; gap:8px; }
    .card { border:1px solid var(--line); border-radius:8px; background:white; padding:10px; }
    .muted { color:var(--muted); font-size:13px; }
    .top-tabs, .tabs { display:flex; gap:8px; flex-wrap:wrap; }
    .tab { background:#eee0f5; color:#4d3260; }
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
    .pdf-button { margin-bottom:10px; }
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
    .temple-summary { margin-top:14px; }
    .temple-summary table { min-width:1160px; table-layout:fixed; }
    .temple-summary th, .temple-summary td { text-align:center; padding:6px 7px; font-size:13px; }
    .temple-summary .temple-heading th { background:#dff0fa; color:#263d55; }
    .temple-summary .temple-target th, .temple-summary .temple-target td { background:#fafafa; font-weight:700; }
    .temple-summary .temple-value { font-size:18px; font-weight:700; color:#201829; }
    .temple-summary .temple-unit { display:block; text-align:right; font-size:11px; font-weight:400; color:#4f4658; }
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
    .arrangement-date { width:116px; }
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
    .nari-cell { display:grid; gap:4px; min-width:170px; }
    .nari-members { display:flex; flex-wrap:wrap; gap:3px; }
    .nari-member { display:inline-flex; align-items:center; gap:3px; padding:2px 4px 2px 6px; border:1px solid #cdb8da; border-radius:4px; background:#f8f2fb; font-size:12px; line-height:1.25; }
    .nari-member-remove { min-width:18px; min-height:18px; padding:0; border:0; border-radius:3px; background:transparent; color:#713d54; font-size:15px; line-height:1; }
    .nari-member-add { min-height:28px; padding:3px 5px; font-size:12px; }
    .nari-note { width:100%; min-height:30px; border:0; border-top:1px solid #ded0e4; border-radius:0; padding:3px 0 0; resize:vertical; font:inherit; font-size:12px; background:transparent; }
    .nari-table { min-width:760px !important; table-layout:fixed; border-collapse:separate !important; border-spacing:0; }
    .nari-table th, .nari-table td { border:0 !important; border-right:1px solid #9b9b9b !important; border-bottom:1px solid #9b9b9b !important; }
    .nari-table th:first-child, .nari-table td:first-child { border-left:1px solid #9b9b9b !important; }
    .nari-table thead th { border-top:1px solid #9b9b9b !important; }
    .staff-cell-input { width:100%; min-height:34px; border:0; border-radius:0; padding:2px; resize:vertical; font:inherit; background:transparent; }
    .staff-members-input { width:100%; min-height:46px; max-height:46px; padding:2px; font:inherit; }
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
      header, .top-tabs, .tabs, button, .pdf-button, .nari-member-add, .nari-note { display:none !important; }
      main { display:block; padding:0; max-width:none; }
      section.page { display:none !important; border:0; padding:0; }
      section.page.active { display:block !important; }
      body { background:white; }
      .table-wrap { overflow:visible; border:0; }
      table { min-width:0; }
      th, td { padding:3px 4px; font-size:10px; line-height:1.2; font-weight:400; }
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
      .lead-input { border:0; padding:0; min-height:0; font-size:10px; }
      #aggregationPage { break-before:auto; page-break-before:auto; }
      #aggregationPage h2 { font-size:14px; margin-bottom:2mm; }
      #aggregationPage .aggregation-toolbar, #aggregationPage .muted { display:none !important; }
      #aggregationPage .table-wrap { overflow:visible; }
      #aggregationPage .aggregation-table { width:100%; min-width:0; table-layout:fixed; }
      #aggregationPage .aggregation-table th, #aggregationPage .aggregation-table td { padding:1.1mm .8mm; font-size:6.8px; line-height:1.12; overflow:hidden; }
      #aggregationPage .aggregation-table th:first-child, #aggregationPage .aggregation-table td:first-child { position:static; width:18mm; }
      #aggregationPage .aggregation-table .aggregation-number { width:100%; min-height:0; border:0; padding:0; font-size:6.8px; text-align:center; box-shadow:none; }
      #aggregationPage .temple-summary { margin-top:3mm; }
      #aggregationPage .temple-summary table { min-width:0; width:100%; }
      #aggregationPage .temple-summary th, #aggregationPage .temple-summary td { padding:1mm .8mm; font-size:6.6px; line-height:1.1; }
      #aggregationPage .temple-summary .temple-value { font-size:8px; }
      #aggregationPage .temple-summary .temple-unit { font-size:5.8px; }
      #arrangementPage h2 { font-size:14px; margin-bottom:2mm; }
      #arrangementPage .muted { display:none !important; }
      #arrangementPage .table-wrap { overflow:visible; }
      #arrangementPage .arrangement-table { width:100%; min-width:0; table-layout:fixed; }
      #arrangementPage .arrangement-table th, #arrangementPage .arrangement-table td { padding:1mm; font-size:7px; line-height:1.12; overflow:hidden; }
      #arrangementPage .arrangement-category { width:18mm; }
      #arrangementPage .arrangement-date { width:24mm; }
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
    }
    @media (max-width: 700px) {
      main { padding:8px; }
      body.full-width main { padding:8px; }
      body.arrangement-wide main { padding:8px 0; }
      body.arrangement-wide #arrangementPage { padding:8px 0; }
      body.arrangement-wide #arrangementPage h2,
      body.arrangement-wide #arrangementPage .muted,
      body.arrangement-wide #arrangementPage .pdf-button,
      body.arrangement-wide #arrangementPage .arrangement-category-add { margin-left:8px; margin-right:8px; width:calc(100% - 16px); }
      section { padding:9px; }
      .participant-basic-grid { grid-template-columns:1fr; }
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
    @media (min-width: 900px) { main { grid-template-columns: 1fr 1fr; } .wide { grid-column:1 / -1; } }
  </style>
</head>
<body>
  <header><h1>${EVENT_NAME}</h1><div class="muted">前日 ${PREVIOUS_DAY} / 当日 ${EVENT_DAY}</div></header>
  <main>
    <nav class="top-tabs wide" id="mainTabs">
      <button class="tab active" data-page="inputPage">参加入力</button>
      <button class="tab external-tab" data-page="externalInputPage">参加入力（他聖院）</button>
      <button class="tab" data-page="denokaiPage">伝道会別一覧</button>
      <button class="tab" data-page="allPage">全体一覧</button>
      <button class="tab" data-page="staffPage">スタッフ表</button>
      <button class="tab" data-page="nariStaffPage">鳴り護摩スタッフ表</button>
      <button class="tab" data-page="receptionPage">受付名簿</button>
      <button class="tab" data-page="mealPage">食事一覧</button>
      <button class="tab" data-page="teaPage">仙丹茶一覧</button>
      <button class="tab" data-page="shuttlePage">送迎一覧</button>
      <button class="tab" data-page="aggregationPage">集計</button>
      <button class="tab" data-page="arrangementPage">手配・届け出</button>
      <button class="tab" data-page="reportPage">報告書用</button>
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
      <button class="secondary pdf-button" onclick="pdfExport()">PDF出力</button>
      <div id="denokaiList" class="cards"></div>
    </section>
    <section id="allPage" class="page wide">
      <h2>全体一覧</h2>
      <button class="secondary pdf-button" onclick="pdfExport()">PDF出力</button>
      <div id="allList" class="cards"></div>
    </section>
    <section id="staffPage" class="page wide">
      <h2>スタッフ表</h2>
      <div class="staff-header-row">
        <button class="secondary pdf-button" onclick="pdfExport()">PDF出力</button>
        <div id="eventRolesHeader" class="event-roles"></div>
      </div>
      <div class="tabs" id="previewTabs"></div>
      <div id="preview"></div>
    </section>
    <section id="nariStaffPage" class="page wide">
      <h2>鳴り護摩スタッフ表</h2>
      <button class="secondary pdf-button" onclick="pdfExport()">PDF出力</button>
      <div id="nariStaffStandalone"></div>
    </section>
    <section id="receptionPage" class="page wide">
      <h2>受付名簿</h2>
      <button class="secondary pdf-button" onclick="pdfExport()">PDF出力</button>
      <div id="receptionList"></div>
    </section>
    <section id="mealPage" class="page wide">
      <h2>食事一覧</h2>
      <button class="secondary pdf-button" onclick="pdfExport()">PDF出力</button>
      <div id="mealList"></div>
    </section>
    <section id="teaPage" class="page wide">
      <h2>仙丹茶一覧</h2>
      <button class="secondary pdf-button" onclick="pdfExport()">PDF出力</button>
      <div id="teaList"></div>
    </section>
    <section id="shuttlePage" class="page wide">
      <h2>送迎一覧</h2>
      <button class="secondary pdf-button" onclick="pdfExport()">PDF出力</button>
      <div id="shuttleList"></div>
    </section>
    <section id="aggregationPage" class="page wide">
      <h2>集計</h2>
      <div class="aggregation-toolbar">
        <button class="secondary pdf-button" onclick="pdfExport()">PDF出力</button>
        <label>入力する伝道会<select id="aggregationDenokai"></select></label>
        <button class="secondary" id="saveAggregation">集計を保存</button>
        <span class="muted" id="aggregationMode"></span>
      </div>
      <div id="aggregationList"></div>
    </section>
    <section id="arrangementPage" class="page wide">
      <h2>手配・届け出</h2>
      <button class="secondary pdf-button" onclick="pdfExport()">PDF出力</button>
      <div class="muted">注文、受取・引取、警察・消防への届け出を記録します。</div>
      <div id="arrangementList"></div>
    </section>
    <section id="reportPage" class="page wide">
      <h2>報告書用</h2>
      <button class="secondary pdf-button" onclick="pdfExport()">PDF出力</button>
      <div id="reportList"></div>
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
    let departmentLeads = {};
    let nariAssignments = {};
    let staffAssignments = {};

    const $ = (id) => document.getElementById(id);
    const pagePaths = {
      inputPage: "/entry",
      externalInputPage: "/external-entry",
      denokaiPage: "/denokai-list",
      allPage: "/all-denokai-list",
      staffPage: "/staff-list",
      nariStaffPage: "/nari-goma-staff-list",
      receptionPage: "/reception-list",
      mealPage: "/meal-list",
      teaPage: "/tea-list",
      shuttlePage: "/shuttle-list",
      aggregationPage: "/aggregation",
      arrangementPage: "/arrangements",
      reportPage: "/report"
    };
    const pathPages = Object.fromEntries(Object.entries(pagePaths).map(([page, path]) => [path, page]));
    pathPages["/sendan-tea-list"] = "teaPage";
    const fullWidthPages = new Set([
      "denokaiPage",
      "allPage",
      "staffPage",
      "nariStaffPage",
      "receptionPage",
      "mealPage",
      "teaPage",
      "shuttlePage",
      "aggregationPage",
      "arrangementPage",
      "reportPage"
    ]);
    const jp = { preparation:"事前", previous_day:"前日", event_day:"当日", after:"事後", none:"申告なし", driver:"ドライバー", passenger:"同乗", shuttle:"送迎希望", need:"要" };

    async function init() {
      master = await fetch("/api/master").then(r => r.json());
      await loadExternalCounts();
      await loadAggregationEntries();
      await loadArrangements();
      await loadExternalParticipation();
      await loadDepartmentLeads();
      await loadNariAssignments();
      await loadStaffAssignments();
      $("denokai").innerHTML = master.denokai.map(d => '<option value="'+d.id+'">'+denokaiLabel(d.name)+'</option>').join("");
      $("denokai").addEventListener("change", renderParticipantLists);
      $("aggregationDenokai").innerHTML = master.denokai.map(d => '<option value="'+d.id+'">'+denokaiLabel(d.name)+'</option>').join("");
      $("aggregationDenokai").value = $("denokai").value;
      $("aggregationDenokai").addEventListener("change", renderAggregationList);
      $("saveAggregation").addEventListener("click", saveAggregation);
      setupExternalMasterSelects();
      setupExternalShuttleSelects();
      bindExternalForm();
      renderPeriodForms();
      await loadList();
      bindMainTabs();
      renderPreviewTabs();
      renderEventRolesHeader();
      const savedPreview = activatePreviewTab(localStorage.getItem("goma.activePreviewPeriod") || "preparation");
      renderPreview(savedPreview);
      renderNariStaffStandalone();
      renderArrangementList();
      const pageFromPath = pathPages[window.location.pathname];
      showPage(pageFromPath || localStorage.getItem("goma.activePage") || "inputPage", false);
    }

    async function pdfExport() {
      const button = document.activeElement instanceof HTMLButtonElement ? document.activeElement : null;
      if (button) {
        button.disabled = true;
        button.textContent = "PDF作成中...";
      }
      try {
        const response = await fetch("/api/pdf", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ path: window.location.pathname })
        });
        if (!response.ok) throw new Error("PDFの作成に失敗しました");
        const blob = await response.blob();
        const download = document.createElement("a");
        download.href = URL.createObjectURL(blob);
        download.download = "hachidai-myouou-gomaku.pdf";
        download.click();
        URL.revokeObjectURL(download.href);
      } catch {
        window.print();
      } finally {
        if (button) {
          button.disabled = false;
          button.textContent = "PDF出力";
        }
      }
    }

    async function loadExternalCounts() {
      const rows = await fetch("/api/external-counts").then(r => r.json());
      externalCounts = Object.fromEntries(rows.map(r => [r.item_key, r.count]));
    }

    async function loadExternalParticipation() {
      externalParticipation = await fetch("/api/external-participation").then(r => r.json());
    }

    async function loadAggregationEntries() {
      const rows = await fetch("/api/aggregation-entries").then(r => r.json());
      aggregationEntries = Object.fromEntries(rows.map(r => [r.denokai_id + ":" + r.item_key, Number(r.value || 0)]));
    }

    async function loadArrangements() {
      const data = await fetch("/api/arrangements").then(r => r.json());
      arrangements = data.arrangements || [];
      arrangementDetails = data.details || [];
    }

    async function loadDepartmentLeads() {
      const rows = await fetch("/api/department-leads").then(r => r.json());
      departmentLeads = Object.fromEntries(rows.map(r => [r.period + ":" + r.department_key, r.leader_name || ""]));
    }

    async function loadNariAssignments() {
      const rows = await fetch("/api/nari-assignments").then(r => r.json());
      nariAssignments = Object.fromEntries(rows.map(r => [r.period + ":" + r.altar + ":" + r.role, {
        participant_ids: Array.isArray(r.participant_ids) ? r.participant_ids.map(Number) : [],
        note: r.note || r.legacy_names || ""
      }]));
    }

    async function loadStaffAssignments() {
      const rows = await fetch("/api/staff-assignments").then(r => r.json());
      staffAssignments = Object.fromEntries(rows.map(r => [r.period + ":" + r.department_key, { participant_ids: r.participant_ids || [], note: r.note || r.legacy_names || "" }]));
    }

    function bindMainTabs() {
      document.querySelectorAll("#mainTabs .tab").forEach(tab => tab.addEventListener("click", e => {
        showPage(e.target.dataset.page);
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
    }

    function renderPeriodForms() {
      $("periodForms").innerHTML = master.periods.map(p => {
        const cls = "period " + p.key;
        const needsParticipation = p.key === "previous_day" || p.key === "event_day";
        const title = needsParticipation
          ? '<div class="participation-title"><h3>'+p.label+'</h3><div class="row"><label class="participation-toggle">スタッフ <input type="checkbox" autocomplete="off" data-day-mode="'+p.key+'" value="staff"></label><label class="participation-toggle">参加のみ <input type="checkbox" autocomplete="off" data-day-mode="'+p.key+'" value="general"></label></div></div>'
          : '<h3>'+p.label+'</h3>';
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
        .sort((a,b) => groupOrder(a.group) - groupOrder(b.group) || a.order - b.order);
      return '<h3>部署</h3><div class="checkgrid">'+deps.map(deptControl).join("")+'</div>';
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
        return '<label class="check other-check"><input type="checkbox" data-dept="'+d.key+'" data-period="'+d.period+'"> その他（<input class="other-note" data-note="'+d.key+'" placeholder="記入欄" disabled>）</label>';
      }
      return '<label class="check"><input type="checkbox" data-dept="'+d.key+'" data-period="'+d.period+'"> '+d.label+'</label>'+sub;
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
      renderPreview(activePreviewPeriod());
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
        renderExternalList();
        renderMealList();
        renderTeaList();
        renderShuttleList();
        renderReceptionList();
        renderParticipantLists();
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
      await loadExternalParticipation();
      renderParticipantLists();
      renderExternalList();
      renderMealList();
      renderTeaList();
      renderShuttleList();
      renderReceptionList();
      renderEventRolesHeader();
      renderAggregationList();
      renderReportList();
      renderNariStaffStandalone();
    }

    function participantCard(p) {
      return '<div class="card"><b>'+escapeText(p.name)+'</b> <span class="muted">'+denokaiLabel(p.denokai_name)+'</span><div class="muted">'+summary(p)+'</div><div class="row"><button class="secondary" onclick="editParticipant('+p.id+')">編集</button><button class="danger" onclick="deleteParticipant('+p.id+')">削除</button></div></div>';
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
      if (!confirm("削除しますか？")) return;
      await fetch("/api/external-participation/"+id, { method:"DELETE" });
      await loadExternalParticipation();
      renderExternalList();
      renderMealList();
      renderTeaList();
      renderShuttleList();
      renderReceptionList();
      renderParticipantLists();
    };

    function participantTable(rows, actions, compact = false, showDenokai = true) {
      if (!rows.length) return '<div class="muted">まだ登録がありません。</div>';
      if (compact) {
        return '<div class="table-wrap side-table"><table><thead><tr><th>氏名</th><th>前日</th><th>当日</th><th class="actions">操作</th></tr></thead><tbody>'+rows.map(p => {
      const nameCell = '<b>'+escapeText(p.name)+'</b>'+(showDenokai ? '<div class="muted">'+denokaiLabel(p.denokai_name)+'</div>' : '');
          return '<tr><td>'+nameCell+(p.executive_committee ? '<div class="muted">実行委員</div>' : '')+'</td><td>'+deptSummary(p, "previous_day")+'</td><td>'+deptSummary(p, "event_day")+'</td><td class="actions"><button class="secondary" onclick="editParticipant('+p.id+')">編集</button> <button class="danger" onclick="deleteParticipant('+p.id+')">削除</button></td></tr>';
        }).join("")+'</tbody></table></div>';
      }
      return '<div class="table-wrap"><table><thead><tr><th class="medium">氏名</th><th class="medium">事前</th><th class="widecol">前日</th><th class="widecol">当日</th><th class="medium">事後</th><th class="widecol">食事・数量</th><th class="medium">移動</th>'+(actions ? '<th class="medium">操作</th>' : '')+'</tr></thead><tbody>'+rows.map(p => {
        const nameCell = '<b>'+escapeText(p.name)+'</b>'+(showDenokai ? '<div class="muted">'+denokaiLabel(p.denokai_name)+'</div>' : '');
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

    function externalDenokaiLabel(name) {
      return "【他聖院：" + escapeText(compactExternalDenokaiName(name)) + "】";
    }

    function externalDenokaiShortLabel(name) {
      return escapeText(compactExternalDenokaiName(name));
    }

    function participantDisplayNameHtml(p) {
      return escapeText(p.name) + denokaiLabel(p.denokai_name);
    }

    function participantDisplayNameText(p) {
      return String(p.name || "") + "【" + String(p.denokai_name || "") + "】";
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
      renderMealList();
      renderTeaList();
      renderReportList();
      renderParticipantLists();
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
      { label:"各種護摩木", items:[["goma_combined_target", "合計目標", "computed"], ["hachidai_target", "八大目標", "computed"], ["hachidai_total", "八大累計", "total"], ["other_total", "その他累計", "total"], ["goma_combined_remaining", "残り", "computed"], ["goma_combined_rate", "達成率", "rate", "goma_combined_target", "goma_combined_total"]] },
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
          +'<td class="arrangement-date"><input type="date" data-arrangement-field="arranged_on" data-arrangement-id="'+row.id+'" value="'+escapeAttr(row.arranged_on || '')+'"></td>'
          +'<td class="arrangement-date"><input type="date" data-arrangement-field="received_on" data-arrangement-id="'+row.id+'" value="'+escapeAttr(row.received_on || '')+'"></td>'
          +'<td class="arrangement-detail-cell">'+detailBlock+'</td>'
          +'</tr>';
      }).join("");
      const cols = '<colgroup><col style="width:102px"><col style="width:150px"><col style="width:120px"><col style="width:138px"><col style="width:128px"><col></colgroup>';
      $("arrangementList").innerHTML = '<div class="table-wrap"><table class="arrangement-table">'+cols+'<thead><tr><th>分類</th><th>手配・届け出先</th><th>担当者</th><th>手配・届け出日</th><th>受取・確認日</th><th>明細</th></tr></thead><tbody>'+rows+'</tbody></table></div><button class="secondary arrangement-category-add" id="addArrangementCategory">＋分類追加</button>';
      document.querySelectorAll("[data-arrangement-field]").forEach(input => input.addEventListener("change", saveArrangementInput));
      document.querySelectorAll("[data-arrangement-detail-field]").forEach(input => input.addEventListener("change", saveArrangementDetailInput));
      document.querySelectorAll("[data-arrangement-add]").forEach(button => button.addEventListener("click", addArrangementDetail));
      $("addArrangementCategory")?.addEventListener("click", addArrangementCategory);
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

    function arrangementPayload(id) {
      const payload = { id:Number(id) };
      document.querySelectorAll('[data-arrangement-id="'+CSS.escape(String(id))+'"]').forEach(input => {
        payload[input.dataset.arrangementField] = input.value;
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
      const groupHeader = '<tr><th rowspan="2"><span class="aggregation-denokai-head"><span>伝道会名</span><span>壇数</span></span></th>'+aggregationGroups.map((group, i) => '<th class="aggregation-group '+aggregationBandClass(i)+'" colspan="'+group.items.length+'">'+group.label+'</th>').join("")+'</tr>';
      const itemHeader = '<tr>'+aggregationColumnItems().map(({ group, item }) => '<th class="aggregation-subhead '+aggregationBandClass(aggregationGroups.indexOf(group))+'">'+item[1]+'</th>').join("")+'</tr>';
      const rows = master.denokai.map(d => {
        const canEdit = admin || Number(d.id) === editableId;
        const cells = aggregationColumnItems().map(({ group, item }) => {
          const band = aggregationBandClass(aggregationGroups.indexOf(group));
          if (item[2] === "rate") return '<td class="'+band+' aggregation-rate">'+aggregationRate(d.id, item[3], item[4])+'</td>';
          if (item[2] === "sum" || item[2] === "computed" || item[2] === "fixed") return '<td class="'+band+'">'+aggregationComputedValue(d.id, item[0]).toLocaleString()+'</td>';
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
        const sum = master.denokai.reduce((acc, d) => acc + aggregationComputedValue(d.id, item[0]), 0);
        return '<td class="'+band+'">'+sum.toLocaleString()+'</td>';
      }).join("");
      $("aggregationList").innerHTML = '<div class="table-wrap"><table class="aggregation-table"><thead>'+groupHeader+itemHeader+'</thead><tbody>'+rows+'</tbody><tfoot><tr class="aggregation-total"><th>合計</th>'+totalCells+'</tr></tfoot></table></div>'+renderTempleSummary();
      document.querySelectorAll("[data-aggregation-key]").forEach(input => input.addEventListener("change", validateAggregationInput));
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
        return { time: entryOf(p, period)[field] || "時刻未定", name: escapeText(p.name)+'<span class="muted">'+denokaiLabel(p.denokai_name)+'</span>', type: general ? "一般" : "スタッフ" };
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
      if (!confirm("削除しますか？")) return;
      await fetch("/api/participants/"+id, { method:"DELETE" });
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
      document.querySelectorAll("[data-staff-members], [data-staff-note]").forEach(input => input.addEventListener("change", saveStaffInput));
    }

    function renderEventRolesHeader() {
      const allowed = ["実行委員長", "副実行委員長", "総務"];
      const roleCards = allowed.map(role => {
        const names = master.roles.filter(r => r.role_name === role).map(r => r.person_name);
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
      participants.forEach(p => p.requests.filter(r => r.period === period && r.department_key === d.key).forEach(r => rows.push(participantDisplayNameText(p)+(r.option1 ? '：'+r.option1 : '')+(r.option2 ? ' / '+r.option2 : '')+(r.note ? '：'+r.note : ''))));
      const lead = departmentLeads[period + ":" + d.key] || "";
      const leadInput = '<input class="lead-input" data-lead-period="'+period+'" data-lead-key="'+d.key+'" value="'+escapeAttr(lead)+'" placeholder="責任者">';
      const key = period + ":" + d.key;
      const saved = staffAssignments[key];
      const suggestedIds = participants.filter(p => p.requests.some(r => r.period === period && r.department_key === d.key)).map(p => Number(p.id));
      const memberIds = saved ? saved.participant_ids.map(Number) : suggestedIds;
      const options = participants.map(p => '<option value="'+p.id+'"'+(memberIds.includes(Number(p.id)) ? ' selected' : '')+'>'+escapeText(participantDisplayNameText(p))+'</option>').join("");
      const staffInput = '<select multiple size="2" class="staff-members-input" data-staff-members data-staff-period="'+period+'" data-staff-key="'+d.key+'">'+options+'</select><textarea class="staff-cell-input" rows="1" data-staff-note data-staff-period="'+period+'" data-staff-key="'+d.key+'" placeholder="補足">'+escapeText(saved?.note || "")+'</textarea>';
      return '<tr><td><b>'+d.label+'</b></td><td>'+leadInput+'</td><td>'+staffInput+'</td></tr>';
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
      const members = document.querySelector('[data-staff-members][data-staff-period="'+CSS.escape(period)+'"][data-staff-key="'+CSS.escape(departmentKey)+'"]');
      const note = document.querySelector('[data-staff-note][data-staff-period="'+CSS.escape(period)+'"][data-staff-key="'+CSS.escape(departmentKey)+'"]');
      const body = { period, department_key: departmentKey, participant_ids: [...members.selectedOptions].map(option => Number(option.value)), note: note.value };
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

    function renderNariStaffTable() {
      return nariStaffTableHtml();
    }

    function renderNariStaffStandalone() {
      $("nariStaffStandalone").innerHTML = nariStaffTableHtml();
      document.querySelectorAll("[data-nari-note]").forEach(input => input.addEventListener("change", saveNariNote));
      document.querySelectorAll("[data-nari-add]").forEach(select => select.addEventListener("change", addNariMember));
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
        if (altarOk && roleOk) names.push(escapeText(p.name)+' <span class="muted">'+denokaiLabel(p.denokai_name)+'</span>');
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
      const selected = participants.filter(p => memberIds.includes(Number(p.id)));
      const available = participants.filter(p => !memberIds.includes(Number(p.id)));
      const members = selected.map(p => '<span class="nari-member">'+participantDisplayNameHtml(p)+'<button type="button" class="nari-member-remove" title="割当から外す" aria-label="'+escapeAttr(participantDisplayNameText(p))+'を外す" data-nari-remove="'+p.id+'" data-nari-period="'+period+'" data-nari-altar="'+altar+'" data-nari-role="'+role+'">×</button></span>').join("");
      const options = available.map(p => '<option value="'+p.id+'">'+escapeText(participantDisplayNameText(p))+'</option>').join("");
      return '<td><div class="nari-cell">'+(members ? '<div class="nari-members">'+members+'</div>' : '')+'<select class="nari-member-add" data-nari-add data-nari-period="'+period+'" data-nari-altar="'+altar+'" data-nari-role="'+role+'"><option value="">参加者を追加</option>'+options+'</select><textarea class="nari-note" data-nari-note data-nari-period="'+period+'" data-nari-altar="'+altar+'" data-nari-role="'+role+'" placeholder="補足">'+escapeText(saved?.note || "")+'</textarea></div></td>';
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

    function addNariMember(e) {
      const select = e.target;
      const participantId = Number(select.value || 0);
      if (!participantId) return;
      const period = select.dataset.nariPeriod;
      const altar = select.dataset.nariAltar;
      const role = select.dataset.nariRole;
      const saved = nariAssignmentFor(period, altar, role);
      const memberIds = saved ? saved.participant_ids : nariSuggestedMemberIds(altar, role, period);
      saveNariAssignment(period, altar, role, [...new Set([...memberIds, participantId])], saved?.note || "");
    }

    function saveNariNote(e) {
      const input = e.target;
      const period = input.dataset.nariPeriod;
      const altar = input.dataset.nariAltar;
      const role = input.dataset.nariRole;
      const saved = nariAssignmentFor(period, altar, role);
      const memberIds = saved ? saved.participant_ids : nariSuggestedMemberIds(altar, role, period);
      saveNariAssignment(period, altar, role, memberIds, input.value);
    }

    function nariHopeBlock(period) {
      const rows = [];
      participants.forEach(p => p.requests.filter(r => r.period === period && isNariRequest(r)).forEach(r => {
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
      const nariRemove = e.target.closest("[data-nari-remove]");
      if (nariRemove) {
        const period = nariRemove.dataset.nariPeriod;
        const altar = nariRemove.dataset.nariAltar;
        const role = nariRemove.dataset.nariRole;
        const saved = nariAssignmentFor(period, altar, role);
        const memberIds = saved ? saved.participant_ids : nariSuggestedMemberIds(altar, role, period);
        saveNariAssignment(period, altar, role, memberIds.filter(id => id !== Number(nariRemove.dataset.nariRemove)), saved?.note || "");
      }
    });

    document.addEventListener("focusin", e => {
      if (e.target.matches('input[type="number"]')) e.target.select();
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
      "/nari-goma-staff-list",
      "/reception-list",
      "/meal-list",
      "/tea-list",
      "/sendan-tea-list",
      "/shuttle-list",
      "/aggregation",
      "/arrangements",
      "/report"
    ]);
    if (appPaths.has(url.pathname)) return new Response(appHtml(), { headers: { "content-type": "text/html; charset=utf-8" } });
    if (url.pathname === "/api/pdf" && request.method === "POST") return createPdf(request, env, appPaths);
    if (url.pathname === "/api/master") return json(await getMaster(env.DB));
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
    const del = url.pathname.match(/^\/api\/participants\/(\d+)$/);
    if (del && request.method === "DELETE") return deleteParticipant(env.DB, Number(del[1]));
    return new Response("Not found", { status: 404 });
  }
};
