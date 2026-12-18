import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const token = process.argv[2];
const baseUrl = (process.argv[3] || 'http://localhost:8080').replace(/\/+$/, '');

if (!token) {
  console.error('Использование: node docker-test/seed.mjs <PERMANENT_TOKEN> [http://localhost:8080]');
  process.exit(1);
}

async function api(method, endpoint, body) {
  const res = await fetch(`${baseUrl}${endpoint}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {})
    },
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    throw new Error(`${method} ${endpoint} -> HTTP ${res.status}: ${typeof data === 'string' ? data : JSON.stringify(data)}`);
  }
  return data;
}

async function ensureProject(name, shortName, leaderId) {
  const existing = await api('GET', '/api/admin/projects?fields=id,name,shortName&$top=200');
  const found = existing.find((p) => p.shortName === shortName || p.name === name);
  if (found) return found;
  return api('POST', '/api/admin/projects?fields=id,name,shortName', {
    name,
    shortName,
    leader: { id: leaderId }
  });
}

async function ensureWorkItemTypes(names) {
  const existing = await api('GET', '/api/admin/timeTrackingSettings/workItemTypes?fields=id,name&$top=200');
  const byName = new Map(existing.map((t) => [t.name, t]));
  for (const name of names) {
    if (byName.has(name)) continue;
    const created = await api('POST', '/api/admin/timeTrackingSettings/workItemTypes?fields=id,name', { name });
    byName.set(name, created);
  }
  return byName;
}

async function enableTimeTracking(projectId, workItemTypes) {
  const current = await api('GET', `/api/admin/projects/${projectId}/timeTrackingSettings?fields=enabled,workItemTypes(id,name)`);
  const merged = new Map((current.workItemTypes || []).map((t) => [t.name, { id: t.id }]));
  for (const [name, t] of workItemTypes) merged.set(name, { id: t.id });
  await api('POST', `/api/admin/projects/${projectId}/timeTrackingSettings`, {
    enabled: true,
    workItemTypes: [...merged.values()]
  });
}

async function ensureProjectCustomField(projectId, fieldName, fieldTypeId, bundleType, valuesToEnsure = [], userIdToAllow = null) {
  let fields = await api('GET', '/api/admin/customFieldSettings/customFields?fields=id,name,fieldType(id)&$top=200');
  let cf = fields.find((f) => f.name.toLowerCase() === fieldName.toLowerCase());
  if (!cf) {
    cf = await api('POST', '/api/admin/customFieldSettings/customFields?fields=id,name,fieldType(id)', {
      name: fieldName,
      fieldType: { id: fieldTypeId }
    });
  }

  const pFields = await api('GET', `/api/admin/projects/${projectId}/customFields?fields=id,field(id,name),bundle(id,values(id,name),individuals(id,login))&$top=200`);
  let attached = pFields.find((pf) => pf.field?.id === cf.id || pf.field?.name?.toLowerCase() === fieldName.toLowerCase());

  if (!attached) {
    const payload = {
      $type: bundleType === 'enum'
        ? 'EnumProjectCustomField'
        : bundleType === 'state'
          ? 'StateProjectCustomField'
          : bundleType === 'user'
            ? 'UserProjectCustomField'
            : 'SimpleProjectCustomField',
      field: { id: cf.id },
      canBeEmpty: true
    };
    attached = await api('POST', `/api/admin/projects/${projectId}/customFields?fields=id,field(id,name),bundle(id,values(id,name),individuals(id,login))`, payload);
  }

  if (bundleType === 'user' && userIdToAllow && attached.bundle?.id) {
    const hasUser = (attached.bundle.individuals || []).some((u) => u.id === userIdToAllow);
    if (!hasUser) {
      await api('POST', `/api/admin/customFieldSettings/bundles/user/${attached.bundle.id}/individuals?fields=id,login`, { id: userIdToAllow });
    }
  }

  if (valuesToEnsure.length && attached.bundle?.id) {
    const bundlePath = bundleType === 'state'
      ? `/api/admin/customFieldSettings/bundles/state/${attached.bundle.id}/values`
      : `/api/admin/customFieldSettings/bundles/enum/${attached.bundle.id}/values`;
    const existingValues = new Set((attached.bundle.values || []).map((v) => v.name.toLowerCase()));
    for (const val of valuesToEnsure) {
      if (existingValues.has(val.toLowerCase())) continue;
      await api('POST', `${bundlePath}?fields=id,name`, {
        name: val,
        ...(bundleType === 'state' ? { isResolved: ['READY FOR RELEASE', 'DONE', 'CLOSED'].includes(val) } : {})
      });
    }
  }
}

async function ensureTag(name) {
  const tags = await api('GET', '/api/tags?fields=id,name&$top=200');
  const found = tags.find((t) => t.name.toLowerCase() === name.toLowerCase());
  if (found) return found;
  return api('POST', '/api/tags?fields=id,name', { name });
}

function isoDateOffset(monthOffset, day) {
  const now = new Date();
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + monthOffset, day, 12, 0, 0));
  return d.getTime();
}

async function main() {
  const me = await api('GET', '/api/users/me?fields=id,login,fullName');
  console.log(`Подключено как: ${me.fullName || me.login} (login=${me.login})`);

  const projects = [
    await ensureProject('Test Core', 'TCORE', me.id),
    await ensureProject('Test Mobile', 'TMOB', me.id)
  ];
  console.log(`Проекты: ${projects.map((p) => `${p.name} (${p.shortName})`).join(', ')}`);

  const workItemTypeNames = ['Разработка', 'Встречи/Проектные коммуникации', 'Оверы. Разработка'];
  const workItemTypes = await ensureWorkItemTypes(workItemTypeNames);

  for (const proj of projects) {
    await enableTimeTracking(proj.id, workItemTypes);
    await ensureProjectCustomField(proj.id, 'Type', 'enum[1]', 'enum', ['Фича', 'Техдолг', 'Bug', 'Работы']);
    await ensureProjectCustomField(proj.id, 'State', 'state[1]', 'state', ['In Progress', 'READY FOR RELEASE', 'DONE', 'CLOSED']);
    await ensureProjectCustomField(proj.id, 'Оценка разработка', 'period', 'simple');
    await ensureProjectCustomField(proj.id, 'Разработчик', 'user[1]', 'user', [], me.id);
  }

  const pashaTag = await ensureTag('Pasha');

  const specs = [
    { project: projects[0], summary: '[TEST] Авторизация OAuth2 в шлюзе', type: 'Фича', state: 'DONE', estimate: 480, tag: true, work: [[-1, 5, 240, 'Разработка'], [-1, 6, 180, 'Разработка'], [-1, 7, 60, 'Встречи/Проектные коммуникации']] },
    { project: projects[0], summary: '[TEST] Рефакторинг пула соединений', type: 'Техдолг', state: 'In Progress', estimate: 360, tag: false, work: [[-1, 10, 180, 'Разработка'], [0, 3, 120, 'Разработка']] },
    { project: projects[0], summary: '[TEST] Фикс таймаута при ретрае', type: 'Bug', state: 'CLOSED', estimate: 240, tag: true, work: [[-1, 12, 180, 'Разработка'], [-1, 13, 90, 'Оверы. Разработка']] },
    { project: projects[0], summary: '[TEST] Новый эндпоинт профиля клиента', type: 'Фича', state: 'READY FOR RELEASE', estimate: 480, tag: false, work: [[-1, 15, 300, 'Разработка'], [-1, 16, 120, 'Разработка']] },
    { project: projects[0], summary: '[TEST] Планирование релиза Q4', type: 'Работы', state: 'DONE', estimate: 120, tag: false, work: [[-1, 18, 90, 'Встречи/Проектные коммуникации'], [0, 4, 60, 'Встречи/Проектные коммуникации']] },
    { project: projects[1], summary: '[TEST] Экран истории операций', type: 'Фича', state: 'DONE', estimate: 480, tag: true, work: [[-1, 8, 360, 'Разработка'], [-1, 9, 180, 'Разработка']] },
    { project: projects[1], summary: '[TEST] Биометрия при входе', type: 'Фича', state: 'In Progress', estimate: 600, tag: false, work: [[-1, 14, 240, 'Разработка'], [0, 5, 180, 'Разработка']] },
    { project: projects[1], summary: '[TEST] Краш на Android 14 при пуше', type: 'Bug', state: 'READY FOR RELEASE', estimate: 240, tag: true, work: [[-1, 19, 150, 'Разработка'], [-1, 20, 60, 'Оверы. Разработка']] },
    { project: projects[1], summary: '[TEST] Обновление Gradle и SDK', type: 'Техдолг', state: 'CLOSED', estimate: 180, tag: false, work: [[-1, 21, 180, 'Разработка']] },
    { project: projects[1], summary: '[TEST] Синк мобильной команды', type: 'Работы', state: 'DONE', estimate: 120, tag: false, work: [[0, 6, 90, 'Встречи/Проектные коммуникации']] }
  ];

  let createdIssues = 0;
  let createdWorkItems = 0;
  let taggedCount = 0;

  const existingIssues = await api('GET', '/api/issues?query=project:%20TCORE,%20TMOB&fields=id,idReadable,summary&$top=200');
  const existingBySummary = new Set(existingIssues.map((i) => i.summary));

  for (const s of specs) {
    if (existingBySummary.has(s.summary)) continue;
    const issue = await api('POST', '/api/issues?fields=id,idReadable,summary', {
      project: { id: s.project.id },
      summary: s.summary,
      customFields: [
        { name: 'Type', $type: 'SingleEnumIssueCustomField', value: { name: s.type } },
        { name: 'State', $type: 'StateIssueCustomField', value: { name: s.state } },
        { name: 'Оценка разработка', $type: 'PeriodIssueCustomField', value: { minutes: s.estimate } },
        { name: 'Разработчик', $type: 'SingleUserIssueCustomField', value: { id: me.id } }
      ]
    });
    createdIssues++;

    if (s.tag) {
      await api('POST', `/api/issues/${issue.id}/tags`, { id: pashaTag.id });
      taggedCount++;
    }

    for (const [mOff, day, minutes, typeName] of s.work) {
      const wt = workItemTypes.get(typeName);
      await api('POST', `/api/issues/${issue.id}/timeTracking/workItems?fields=id`, {
        duration: { minutes },
        date: isoDateOffset(mOff, day),
        author: { id: me.id },
        type: wt ? { id: wt.id } : undefined,
        text: `Тестовое списание (${typeName})`
      });
      createdWorkItems++;
    }
  }

  const teamsJson = [
    {
      projectName: 'Test Core',
      closed_tasks_condition: 'State: {READY FOR RELEASE}, {DONE}, {CLOSED}',
      teams: [
        {
          name: 'Core Backend',
          capacity_in_hours: 16,
          lead: me.login,
          members: [me.login]
        }
      ]
    },
    {
      projectName: 'Test Mobile',
      closed_tasks_condition: 'State: {READY FOR RELEASE}, {DONE}, {CLOSED}',
      teams: [
        {
          name: 'Mobile Squad',
          capacity_in_hours: 12,
          lead: me.login,
          members: [me.login]
        }
      ]
    }
  ];
  fs.writeFileSync(path.join(__dirname, 'teams.json'), JSON.stringify(teamsJson, null, 2) + '\n', 'utf8');

  console.log(`Готово! Создано задач: ${createdIssues}, списаний времени: ${createdWorkItems}, с тегом Pasha: ${taggedCount}.`);
  console.log(`Файл docker-test/teams.json обновлён под логин "${me.login}".`);
}

main().catch((err) => {
  console.error('Ошибка seed:', err.message);
  process.exit(1);
});
