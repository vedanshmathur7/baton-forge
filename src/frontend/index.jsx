import React, { useEffect, useMemo, useState } from 'react';
import ForgeReconciler, {
  Box, Stack, Inline, Heading, Text, Button, LoadingButton, ButtonGroup, Select, RadioGroup, DatePicker, Label,
  Lozenge, Badge, Tag, TagGroup, SectionMessage, EmptyState, Spinner, ProgressBar, ProgressTracker, DynamicTable,
  Tabs, TabList, Tab, TabPanel, Checkbox, Link, Strong, xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const STEPS = ['Who & why', 'Review context', 'Assign successors', 'Done'];
const REASONS = [
  { name: 'reason', value: 'leave', label: 'Going on leave' },
  { name: 'reason', value: 'exit', label: 'Leaving the company' },
  { name: 'reason', value: 'move', label: 'Changing teams' },
];
const SECTIONS = [
  ['openWork', 'Open work', 'Assigned to them and not done yet.'],
  ['hiddenCommitments', 'Waiting on them', 'Someone asked them something or needs their approval.'],
  ['knowledge', 'Knowledge', 'Pages they wrote or mostly maintain.'],
  ['recurringDuties', 'Recurring duties', 'Things they do every time, found in workflow history.'],
  ['collaborators', 'Who to ask', 'People they worked with most in the last 90 days.'],
];
const CONFIDENCE = { high: 'success', medium: 'inprogress', low: 'default' };
const RISK = { high: 'removed', medium: 'moved', low: 'success' };

const card = xcss({ padding: 'space.200', borderRadius: 'border.radius.200', backgroundColor: 'elevation.surface.raised', boxShadow: 'elevation.shadow.raised' });
const page = xcss({ padding: 'space.300', maxWidth: '1100px' });

// Short facts render as tags; longer sentences (e.g. "Meera Iyer asked them 3d ago") as text,
// so nothing gets truncated.
function Reasons({ reasons = [] }) {
  const short = reasons.filter((r) => r.length <= 22);
  const long = reasons.filter((r) => r.length > 22);
  return (
    <Stack space="space.050">
      {long.length > 0 && <Text>{long.join(' · ')}</Text>}
      {short.length > 0 && (
        <TagGroup>
          {short.map((r) => (
            <Tag key={r} text={r} />
          ))}
        </TagGroup>
      )}
    </Stack>
  );
}

// ── Home ────────────────────────────────────────────────────────────────
function Home({ status, onStart, onRefresh, onDrill, onProgress }) {
  const [busy, setBusy] = useState(null);
  const [areas, setAreas] = useState(null);
  const [team, setTeam] = useState(null);
  const stats = status.stats || { nodes: {}, edges: 0 };
  const people = stats.nodes.person || 0;
  const mapped = (stats.nodes.issue || 0) + (stats.nodes.page || 0);
  const sync = status.sync || {};

  useEffect(() => {
    if (!mapped) return;
    invoke('busFactor', {}).then((a) => setAreas(a.slice(0, 4))).catch(() => setAreas([]));
    invoke('resilience').then(setTeam).catch(() => setTeam(null));
  }, [mapped]);

  const act = async (name, fn) => {
    setBusy(name);
    try {
      await invoke(fn);
    } finally {
      setBusy(null);
      onRefresh();
    }
  };

  if (!mapped) {
    return (
      <EmptyState
        header="Baton hasn’t mapped your team yet"
        description="Baton scans Jira and Confluence to learn who works on what. It takes a minute or two. You can also load a demo team to try it straight away."
        primaryAction={<LoadingButton appearance="primary" isLoading={busy === 'sync'} onClick={() => act('sync', 'startSync')}>Scan this site</LoadingButton>}
        secondaryAction={<LoadingButton isLoading={busy === 'demo'} onClick={() => act('demo', 'loadDemo')}>Load demo team</LoadingButton>}
      />
    );
  }

  return (
    <Stack space="space.300">
      <Box xcss={card}>
        <Inline spread="space-between" alignBlock="center">
          <Stack space="space.050">
            <Heading size="medium">Someone handing over their work?</Heading>
            <Text>Baton finds everything they own, who’s waiting on them, and who should pick each piece up.</Text>
          </Stack>
          <Button appearance="primary" onClick={onStart}>Start a handover</Button>
        </Inline>
      </Box>

      <Inline space="space.200" alignBlock="center">
        <Text>
          <Badge>{people}</Badge> people · <Badge max={false}>{stats.nodes.issue || 0}</Badge> issues · <Badge max={false}>{stats.nodes.page || 0}</Badge> pages mapped
        </Text>
        {sync.state === 'running' || sync.state === 'queued' ? (
          <Inline space="space.100" alignBlock="center">
            <Spinner size="small" />
            <Text>Scanning… {sync.issues || 0} issues, {sync.pages || 0} pages</Text>
          </Inline>
        ) : (
          <ButtonGroup>
            <LoadingButton appearance="subtle" isLoading={busy === 'sync'} onClick={() => act('sync', 'startSync')}>Rescan</LoadingButton>
            {stats.nodes.person && <LoadingButton appearance="subtle" isLoading={busy === 'demo'} onClick={() => act('demo', 'loadDemo')}>Reload demo team</LoadingButton>}
          </ButtonGroup>
        )}
      </Inline>
      {sync.state === 'error' && <SectionMessage appearance="error" title="The last scan failed"><Text>{sync.error}</Text></SectionMessage>}

      <Box xcss={card}>
        <Stack space="space.150">
          <Inline spread="space-between" alignBlock="center">
            <Heading size="small">Bus-factor radar</Heading>
            <Button onClick={() => onDrill(team?.people?.[0]?.personId)}>Run a fire drill</Button>
          </Inline>
          {team?.areas > 0 && (
            <Stack space="space.075">
              <Text>
                <Strong>{team.safe} of {team.areas}</Strong> areas would still have someone who knows them, whoever left tomorrow.
                {team.people[0]?.stalls > 0 ? ` Losing ${team.people[0].name} would hurt most.` : ''}
              </Text>
              <ProgressBar ariaLabel="Areas that survive any one person leaving" value={team.safe / team.areas} appearance={team.safe === team.areas ? 'success' : 'default'} />
            </Stack>
          )}
          <Text>Areas where most of the work comes from one person:</Text>
          {!areas ? (
            <Spinner />
          ) : areas.length === 0 ? (
            <Text>No single-person risks found.</Text>
          ) : (
            <DynamicTable
              head={{ cells: [{ key: 'a', content: 'Area' }, { key: 'p', content: 'Mostly held by' }, { key: 'b', content: 'Backup' }, { key: 'r', content: 'Risk' }] }}
              rows={areas.map((a) => ({
                key: a.id,
                cells: [
                  { key: 'a', content: `${a.label} (${a.kind})` },
                  { key: 'p', content: `${a.top.name} · ${Math.round(a.top.share * 100)}%` },
                  { key: 'b', content: a.backup?.name || '—' },
                  { key: 'r', content: <Lozenge appearance={RISK[a.risk]}>{a.risk}</Lozenge> },
                ],
              }))}
            />
          )}
        </Stack>
      </Box>

      {status.handovers?.length > 0 && (
        <Stack space="space.100">
          <Heading size="small">Recent handovers</Heading>
          <DynamicTable
            head={{ cells: [{ key: 'w', content: 'Person' }, { key: 'r', content: 'Reason' }, { key: 'd', content: 'Created' }, { key: 'p', content: 'Page' }, { key: 's', content: 'Since then' }] }}
            rows={status.handovers.map((h) => ({
              key: h.id,
              cells: [
                { key: 'w', content: h.result?.personName || h.person_id.replace(/^person:(demo-)?/, '') },
                { key: 'r', content: REASONS.find((x) => x.value === h.reason)?.label || h.reason },
                { key: 'd', content: String(h.created_at).slice(0, 10) },
                { key: 'p', content: h.result?.page?.url ? <Link href={h.result.page.url} openNewTab>Open</Link> : '—' },
                { key: 's', content: <Button spacing="compact" onClick={() => onProgress(h.id)}>Check progress</Button> },
              ],
            }))}
          />
        </Stack>
      )}
    </Stack>
  );
}

// ── Fire drill ──────────────────────────────────────────────────────────
const DRILL = {
  stalls: ['removed', 'nobody left'],
  fragile: ['moved', 'one person left'],
  covered: ['success', 'covered'],
};

const count = (n, word) => `${n || 'no'} ${word}${n === 1 ? '' : 's'}`;

function DrillView({ people, initialId, onHandover, onBack }) {
  const [personId, setPersonId] = useState(initialId);
  const [drill, setDrill] = useState(null);
  const [failed, setFailed] = useState(null);
  const [asked, setAsked] = useState({});
  const options = people.map((p) => ({ label: `${p.name}${p.title ? ` · ${p.title}` : ''}${p.demo ? ' (demo)' : ''}`, value: p.id }));

  useEffect(() => {
    if (!personId) return undefined;
    let current = true; // ignore a slow answer for someone picked earlier
    setDrill(null);
    setFailed(null);
    setAsked({});
    invoke('fireDrill', { personId })
      .then((d) => current && setDrill(d))
      .catch((e) => current && setFailed(String(e.message || e)));
    return () => {
      current = false;
    };
  }, [personId]);

  const ask = async (a) => {
    setAsked((s) => ({ ...s, [a.id]: 'busy' }));
    const r = await invoke('askToPair', { key: a.pairOn.key, backupId: a.backup.personId, personName: drill.person.name, area: a.label }).catch((e) => ({ error: String(e.message || e) }));
    setAsked((s) => ({ ...s, [a.id]: r.ok ? 'done' : r.error || 'failed' }));
  };

  const isDemo = personId?.includes('demo-');
  const first = drill?.person.name.split(' ')[0];
  const awayToo = [...new Set(drill?.areas.flatMap((a) => a.alsoAway) || [])];
  const stalls = drill?.areas.filter((a) => a.state === 'stalls').length || 0;
  const fragile = drill?.areas.filter((a) => a.state === 'fragile').length || 0;
  const title = !drill
    ? ''
    : stalls
      ? `${stalls} area${stalls > 1 ? 's' : ''} would have nobody left who knows ${stalls > 1 ? 'them' : 'it'}`
      : fragile
        ? `${fragile} area${fragile > 1 ? 's' : ''} would depend on one person`
        : 'The team would cope';

  return (
    <Stack space="space.250">
      <Stack space="space.050">
        <Heading size="medium">Fire drill</Heading>
        <Text>Pick someone. Baton shows what would break if they were gone tomorrow, and who to train now. Running it changes nothing.</Text>
      </Stack>
      <Stack space="space.075">
        <Label labelFor="drill-person">Who is gone tomorrow?</Label>
        <Select inputId="drill-person" options={options} value={options.find((o) => o.value === personId)} onChange={(o) => setPersonId(o?.value)} placeholder="Search people" />
      </Stack>
      {failed && <SectionMessage appearance="error" title="The drill didn’t run"><Text>{failed}</Text></SectionMessage>}
      {personId && !drill && !failed && <Spinner />}
      {drill && (
        <Stack space="space.200">
          <SectionMessage appearance={stalls ? 'error' : fragile ? 'warning' : 'success'} title={title}>
            <Text>
              {awayToo.length > 0 ? `Already away, so not counted: ${awayToo.join(', ')}. ` : ''}
              {`${drill.person.name} also holds ${count(drill.openWork.length, 'open issue')}, ${count(drill.waiting.length, 'request')} people are waiting on, and ${count(drill.soleDocs.length, 'page')} only they maintain.`}
            </Text>
          </SectionMessage>
          {drill.areas.length > 0 && (
            <DynamicTable
              head={{ cells: [{ key: 'a', content: 'Area', width: 24 }, { key: 'w', content: `Without ${first}`, width: 18 }, { key: 'b', content: 'Train as backup', width: 30 }, { key: 'p', content: 'Pair on', width: 28 }] }}
              rows={drill.areas.map((a) => ({
                key: a.id,
                cells: [
                  { key: 'a', content: <Stack><Text>{`${a.label} (${a.kind})`}</Text><Text size="small">{`${first} holds ${Math.round(a.share * 100)}%`}</Text></Stack> },
                  { key: 'w', content: <Stack space="space.050"><Inline><Lozenge appearance={DRILL[a.state][0]}>{DRILL[a.state][1]}</Lozenge></Inline>{a.left.length > 0 && <Text size="small">{a.left.slice(0, 2).join(', ')}</Text>}</Stack> },
                  { key: 'b', content: a.backup ? <Stack><Text><Strong>{a.backup.name}</Strong></Text><Text size="small">{a.backup.reasons.join(' · ')}</Text></Stack> : <Text>{a.state === 'covered' ? 'Not needed' : 'Nobody close enough yet'}</Text> },
                  {
                    key: 'p',
                    content: a.backup && a.pairOn ? (
                      <Stack space="space.050">
                        {a.pairOn.url ? <Link href={a.pairOn.url} openNewTab>{`${a.pairOn.key} ${a.pairOn.title}`}</Link> : <Text>{`${a.pairOn.key} ${a.pairOn.title}`}</Text>}
                        {!isDemo && (asked[a.id] === 'done' ? <Text size="small">Asked in a comment ✓</Text> : (
                          <Inline><LoadingButton spacing="compact" isLoading={asked[a.id] === 'busy'} onClick={() => ask(a)}>{`Ask ${a.backup.name.split(' ')[0]} to pair`}</LoadingButton></Inline>
                        ))}
                        {asked[a.id] && !['busy', 'done'].includes(asked[a.id]) && <Text size="small">{asked[a.id]}</Text>}
                      </Stack>
                    ) : '—',
                  },
                ],
              }))}
            />
          )}
          {drill.soleDocs.length > 0 && (
            <Stack space="space.050">
              <Heading size="xsmall">{`Ask ${first} to walk someone through`}</Heading>
              {drill.soleDocs.slice(0, 5).map((k) => (
                <Text key={k.id}>{k.url ? <Link href={k.url} openNewTab>{k.title}</Link> : k.title}{` (${k.reasons.join(', ')})`}</Text>
              ))}
            </Stack>
          )}
        </Stack>
      )}
      <ButtonGroup>
        {drill && <Button appearance="primary" onClick={() => onHandover(personId)}>{`They’re really leaving: hand over`}</Button>}
        <Button appearance="subtle" onClick={onBack}>Back</Button>
      </ButtonGroup>
    </Stack>
  );
}

// ── Handover progress ───────────────────────────────────────────────────
const PROGRESS = { done: ['success', 'done'], active: ['inprogress', 'picked up'], waiting: ['default', 'not started'] };

function ProgressView({ id, onBack }) {
  const [p, setP] = useState(undefined);
  useEffect(() => {
    invoke('progress', { id }).then(setP).catch(() => setP(null));
  }, [id]);
  if (p === undefined) return <Spinner />;
  return (
    <Stack space="space.200">
      {!p ? (
        <Text>This handover’s details are no longer available.</Text>
      ) : (
        <Stack space="space.200">
          <Stack space="space.075">
            <Heading size="medium">{`${p.personName}’s handover: ${p.landed} of ${p.total} picked up`}</Heading>
            <ProgressBar ariaLabel="Items picked up" value={p.total ? p.landed / p.total : 0} appearance={p.landed === p.total ? 'success' : 'default'} />
            <Text>
              {p.demo
                ? 'Demo items live only in Baton, so they stay “not started”. On real work this follows Jira and Confluence activity by each new owner.'
                : 'From Jira and Confluence activity by each new owner since the handover. Updated hourly. Also a quick catch-up for the person coming back.'}
            </Text>
            {p.pageUrl && <Link href={p.pageUrl} openNewTab>Open the handover page</Link>}
          </Stack>
          <DynamicTable
            head={{ cells: [{ key: 't', content: 'Item', width: 50 }, { key: 'o', content: 'New owner', width: 28 }, { key: 's', content: 'Since then', width: 22 }] }}
            rowsPerPage={20}
            rows={p.items.map((i) => ({
              key: i.itemId,
              cells: [
                { key: 't', content: i.url ? <Link href={i.url} openNewTab>{i.key ? `${i.key} ${i.title}` : i.title}</Link> : <Text>{i.key ? `${i.key} ${i.title}` : i.title}</Text> },
                { key: 'o', content: i.owner },
                { key: 's', content: i.kind === 'duty' && i.state === 'waiting' ? '—' : <Lozenge appearance={PROGRESS[i.state][0]}>{PROGRESS[i.state][1]}</Lozenge> },
              ],
            }))}
          />
        </Stack>
      )}
      <Inline><Button onClick={onBack}>Back to Baton</Button></Inline>
    </Stack>
  );
}

// ── Step 1 ──────────────────────────────────────────────────────────────
function WhoStep({ form, setForm, people, onNext, onCancel }) {
  const options = people.map((p) => ({ label: `${p.name}${p.title ? ` · ${p.title}` : ''}${p.demo ? ' (demo)' : ''}`, value: p.id }));
  return (
    <Stack space="space.250">
      <Stack space="space.075">
        <Label labelFor="person">Who is handing over?</Label>
        <Select inputId="person" options={options} value={options.find((o) => o.value === form.personId)} onChange={(o) => setForm({ ...form, personId: o?.value, personName: people.find((p) => p.id === o?.value)?.name })} placeholder="Search people" />
      </Stack>
      <Stack space="space.075">
        <Label labelFor="reason">Why?</Label>
        <RadioGroup name="reason" options={REASONS} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
      </Stack>
      <Inline space="space.200">
        <Stack space="space.075">
          <Label labelFor="start">From</Label>
          <DatePicker id="start" placeholder="Today" value={form.startDate} onChange={(v) => setForm({ ...form, startDate: v })} />
        </Stack>
        {form.reason === 'leave' && (
          <Stack space="space.075">
            <Label labelFor="end">Back on</Label>
            <DatePicker id="end" placeholder="Not sure yet" value={form.endDate} onChange={(v) => setForm({ ...form, endDate: v })} />
          </Stack>
        )}
      </Inline>
      <ButtonGroup>
        <Button appearance="primary" isDisabled={!form.personId} onClick={onNext}>Find their context</Button>
        <Button appearance="subtle" onClick={onCancel}>Cancel</Button>
      </ButtonGroup>
    </Stack>
  );
}

// ── Step 2 ──────────────────────────────────────────────────────────────
function ReviewStep({ handover, included, setIncluded, onNext, onBack }) {
  const s = handover.sections;
  // Items start included (undefined), so the first click must set false, not !undefined.
  const toggle = (id) => setIncluded({ ...included, [id]: included[id] === false });
  const setAll = (items, on) => setIncluded({ ...included, ...Object.fromEntries(items.map((i) => [i.id, on])) });
  const rows = (items, selectable) =>
    items.map((i) => ({
      key: i.id,
      cells: [
        { key: 'c', content: selectable ? <Checkbox isChecked={included[i.id] !== false} onChange={() => toggle(i.id)} label="" /> : '' },
        { key: 't', content: i.url ? <Link href={i.url} openNewTab>{i.key ? `${i.key} ${i.title}` : i.title}</Link> : <Text>{i.key ? `${i.key} ${i.title}` : i.title}</Text> },
        { key: 'r', content: <Reasons reasons={i.reasons} /> },
      ],
    }));
  const total = SECTIONS.slice(0, 4).reduce((n, [k]) => n + s[k].length, 0);

  return (
    <Stack space="space.200">
      <SectionMessage appearance="information" title={`Baton found ${total} things ${handover.person.name} is holding`}>
        <Text>Untick anything that doesn’t need a new owner. Each row says why it’s here.{handover.hiddenForPermissions ? ` ${handover.hiddenForPermissions} item(s) are hidden because you can’t view them.` : ''}</Text>
      </SectionMessage>
      <Tabs id="sections">
        <TabList>
          {SECTIONS.map(([k, label]) => (
            <Tab key={k}>{`${label} (${s[k].length})`}</Tab>
          ))}
        </TabList>
        {SECTIONS.map(([k, , help]) => (
          <TabPanel key={k}>
            <Stack space="space.100">
              <Inline spread="space-between" alignBlock="center">
                <Text>{help}</Text>
                {k !== 'collaborators' && s[k].length > 1 && (
                  <ButtonGroup>
                    <Button appearance="subtle" spacing="compact" onClick={() => setAll(s[k], true)}>Select all</Button>
                    <Button appearance="subtle" spacing="compact" onClick={() => setAll(s[k], false)}>Select none</Button>
                  </ButtonGroup>
                )}
              </Inline>
              {s[k].length ? (
                <DynamicTable head={{ cells: [{ key: 'c', content: '' }, { key: 't', content: 'Item' }, { key: 'r', content: 'Why it’s here' }] }} rows={rows(s[k], k !== 'collaborators')} />
              ) : (
                <Text>Nothing here.</Text>
              )}
            </Stack>
          </TabPanel>
        ))}
      </Tabs>
      <ButtonGroup>
        <Button appearance="primary" onClick={onNext}>Choose successors</Button>
        <Button appearance="subtle" onClick={onBack}>Back</Button>
      </ButtonGroup>
    </Stack>
  );
}

// ── Step 3 ──────────────────────────────────────────────────────────────
function AssignStep({ handover, items, picks, setPicks, people, onPublish, onBack, publishing, spaces, spaceId, setSpaceId }) {
  const spaceOptions = (spaces || []).map((s) => ({ label: `${s.name} (${s.key})`, value: s.id }));
  const options = people.filter((p) => p.id !== handover.person.id).map((p) => ({ label: p.name, value: p.id }));
  const summary = useMemo(() => {
    const m = new Map();
    for (const i of items) {
      const who = people.find((p) => p.id === picks[i.id])?.name || 'Unassigned';
      m.set(who, (m.get(who) || 0) + 1);
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [items, picks, people]);
  const isDemo = handover.person.id.includes('demo-');
  const noConfluence = spaces?.length === 0;
  const reassigns = isDemo ? 0 : items.filter((i) => i.kind === 'open' && picks[i.id]).length;
  const comments = isDemo ? 0 : items.filter((i) => (i.kind === 'waiting' || i.kind === 'approval') && picks[i.id]).length;

  const heavy = summary.find(([who, n]) => who !== 'Unassigned' && items.length >= 5 && n / items.length > 0.4);
  return (
    <Stack space="space.200">
      {heavy && (
        <SectionMessage appearance="information" title={`${heavy[0]} would take ${heavy[1]} of ${items.length} items`}>
          <Text>They’re the strongest match for most of this work. Consider spreading lower-priority items to build a backup, so this doesn’t become the next bus-factor risk.</Text>
        </SectionMessage>
      )}
      <Inline space="space.100" alignBlock="center">
        {summary.map(([who, n]) => (
          <Tag key={who} text={`${who}: ${n}`} />
        ))}
      </Inline>
      <DynamicTable
        head={{ cells: [{ key: 't', content: 'Item', width: 34 }, { key: 's', content: 'Hand to', width: 24 }, { key: 'w', content: 'Why them', width: 42 }] }}
        rows={items.map((i) => {
          const top = i.successors?.find((x) => x.personId === picks[i.id]);
          return {
            key: i.id,
            cells: [
              { key: 't', content: <Text>{i.key ? `${i.key} ${i.title}` : i.title}</Text> },
              { key: 's', content: <Select options={options} value={options.find((o) => o.value === picks[i.id])} onChange={(o) => setPicks({ ...picks, [i.id]: o?.value })} placeholder="Choose…" /> },
              {
                key: 'w',
                content: top ? (
                  <Stack space="space.050">
                    <Inline>
                      <Lozenge appearance={CONFIDENCE[top.confidence]}>{`${top.confidence} confidence`}</Lozenge>
                    </Inline>
                    <Text>{top.reasons.join(' · ')}</Text>
                  </Stack>
                ) : (
                  <Text>Your choice</Text>
                ),
              },
            ],
          };
        })}
      />
      {spaceOptions.length > 0 && (
        <Stack space="space.075">
          <Label labelFor="space">Save the handover page in</Label>
          <Select inputId="space" options={spaceOptions} value={spaceOptions.find((o) => o.value === spaceId)} onChange={(o) => setSpaceId(o?.value)} />
        </Stack>
      )}
      <SectionMessage appearance="warning" title="Nothing changes until you publish">
        <Text>
          {isDemo
            ? `This is the demo team, so no Jira issues will change. ${noConfluence ? 'The plan is saved in Baton.' : 'Publishing creates a real Confluence handover page with every item and its new owner.'}`
            : `Publishing will reassign ${reassigns} Jira issue(s), leave a hand-off comment on ${comments} issue(s) where someone is waiting${noConfluence ? '' : ', and create a Confluence handover page'}. Every change is made under your name and logged.`}
        </Text>
      </SectionMessage>
      <ButtonGroup>
        <LoadingButton appearance="primary" isLoading={publishing} onClick={onPublish}>Publish handover</LoadingButton>
        <Button appearance="subtle" onClick={onBack}>Back</Button>
      </ButtonGroup>
    </Stack>
  );
}

// ── Step 4 ──────────────────────────────────────────────────────────────
function DoneStep({ result, personName, onHome, onProgress }) {
  return (
    <Stack space="space.200">
      <SectionMessage appearance="success" title={`${personName}’s handover is published`}>
        <Stack space="space.050">
          <Text>{result.reassigned.length} issue(s) reassigned · {result.commented.length} people told who’s picking up · {result.skipped.length} item(s) recorded on the page{result.failed.length ? ` · ${result.failed.length} failed` : ''}</Text>
          {result.page?.url && <Link href={result.page.url} openNewTab>Open the handover page in Confluence</Link>}
        </Stack>
      </SectionMessage>
      {(!result.page || result.page.error) && (
        <SectionMessage appearance="warning" title="The Confluence page wasn’t created">
          <Text>
            {result.page?.error || 'Confluence didn’t respond.'} The handover itself is saved in Baton.{' '}
            {result.page?.noConfluence ? 'Add Confluence to this site to also get a shareable page.' : 'Pick another space and publish again to get the page.'}
          </Text>
        </SectionMessage>
      )}
      <Text>Tip: anyone can now ask the Baton agent in Rovo “What did {personName} hand over to me?”</Text>
      <ButtonGroup>
        <Button appearance="primary" onClick={onProgress}>See who has what</Button>
        <Button appearance="subtle" onClick={onHome}>Back to Baton</Button>
      </ButtonGroup>
    </Stack>
  );
}

// ── App ─────────────────────────────────────────────────────────────────
function App() {
  const [status, setStatus] = useState(null);
  const [step, setStep] = useState(-1);
  const [people, setPeople] = useState([]);
  const [form, setForm] = useState({ reason: 'leave' });
  const [handover, setHandover] = useState(null);
  const [included, setIncluded] = useState({});
  const [picks, setPicks] = useState({});
  const [publishing, setPublishing] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [spaces, setSpaces] = useState(null);
  const [spaceId, setSpaceId] = useState(null);
  const [view, setView] = useState(null); // null = home / wizard, or { name: 'drill' | 'progress', id }

  const refresh = () => invoke('status').then(setStatus).catch((e) => setError(String(e.message || e)));
  useEffect(() => {
    refresh();
    invoke('twgProbe').catch(() => {});
  }, []);
  useEffect(() => {
    if (status?.sync?.state !== 'running' && status?.sync?.state !== 'queued') return undefined;
    const t = setTimeout(refresh, 3000);
    return () => clearTimeout(t);
  }, [status]);

  const fail = (e) => setError(String(e?.message || e));

  const start = async (personId) => {
    try {
      const list = await invoke('people');
      setPeople(list);
      setError(null);
      setPicks({});
      setForm({ reason: 'leave', personId, personName: list.find((p) => p.id === personId)?.name });
      setView(null);
      setStep(0);
    } catch (e) {
      fail(e);
    }
  };

  const drill = async (personId) => {
    try {
      setPeople(await invoke('people'));
      setError(null);
      setView({ name: 'drill', id: personId });
    } catch (e) {
      fail(e);
    }
  };

  const progress = (id) => {
    setStep(-1);
    setView({ name: 'progress', id });
  };

  const review = async () => {
    setStep(1);
    setHandover(null);
    setPicks({});
    try {
      setHandover(await invoke('handover', { personId: form.personId }));
      setError(null);
      setIncluded({});
    } catch (e) {
      fail(e);
      setStep(0);
    }
  };

  const assignable = handover ? ['openWork', 'hiddenCommitments', 'knowledge', 'recurringDuties'].flatMap((k) => handover.sections[k]).filter((i) => included[i.id] !== false) : [];

  const toAssign = () => {
    const p = {};
    for (const i of assignable) p[i.id] = picks[i.id] ?? i.successors?.[0]?.personId;
    setPicks(p);
    setStep(2);
    if (!spaces) {
      invoke('spaces').then((list) => {
        setSpaces(list);
        if (list?.length && !spaceId) setSpaceId(list[0].id);
      }).catch(() => setSpaces([]));
    }
  };

  const publish = async () => {
    setPublishing(true);
    try {
      const plan = {
        personId: form.personId,
        personName: form.personName,
        reason: form.reason,
        startDate: form.startDate,
        endDate: form.endDate,
        spaceId,
        assignments: assignable.map((i) => ({ itemId: i.id, nodeId: i.nodeId, kind: i.kind, key: i.key, title: i.title, toId: picks[i.id], toName: people.find((p) => p.id === picks[i.id])?.name })),
      };
      setResult(await invoke('publish', { plan }));
      setStep(3);
    } catch (e) {
      setError(String(e.message || e));
    } finally {
      setPublishing(false);
    }
  };

  const home = () => {
    setStep(-1);
    setView(null);
    setResult(null);
    setError(null);
    refresh();
  };

  return (
    <Box xcss={page}>
      <Stack space="space.300">
        <Stack space="space.050">
          <Heading size="large">Baton</Heading>
          <Text>Hand over work and knowledge, so nothing gets dropped.</Text>
        </Stack>
        {error && <SectionMessage appearance="error" title="Something went wrong"><Text>{error}</Text></SectionMessage>}
        {!status ? (
          <Spinner size="large" />
        ) : view?.name === 'drill' ? (
          <DrillView people={people} initialId={view.id} onHandover={start} onBack={home} />
        ) : view?.name === 'progress' ? (
          <ProgressView id={view.id} onBack={home} />
        ) : step < 0 ? (
          <Home status={status} onStart={() => start()} onRefresh={refresh} onDrill={drill} onProgress={progress} />
        ) : (
          <Stack space="space.300">
            <ProgressTracker items={STEPS.map((label, i) => ({ id: label, label, percentageComplete: i < step ? 100 : 0, status: i < step ? 'visited' : i === step ? 'current' : 'unvisited' }))} />
            {step === 0 && <WhoStep form={form} setForm={setForm} people={people} onNext={review} onCancel={home} />}
            {step === 1 && (handover ? <ReviewStep handover={handover} included={included} setIncluded={setIncluded} onNext={toAssign} onBack={() => setStep(0)} /> : (
              <Inline space="space.100" alignBlock="center"><Spinner /><Text>Mapping {form.personName}’s work, conversations and pages…</Text></Inline>
            ))}
            {step === 2 && <AssignStep handover={handover} items={assignable} picks={picks} setPicks={setPicks} people={people} onPublish={publish} onBack={() => setStep(1)} publishing={publishing} spaces={spaces} spaceId={spaceId} setSpaceId={setSpaceId} />}
            {step === 3 && result && <DoneStep result={result} personName={form.personName} onHome={home} onProgress={() => progress(result.id)} />}
          </Stack>
        )}
      </Stack>
    </Box>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
