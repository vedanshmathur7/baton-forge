import api from '@forge/api';

// Teamwork Graph (Preview). Only callable asUser, so it runs in resolvers / actions, never in the
// background sync. Every call is best-effort: if TWG is unavailable the app keeps working on its
// own graph.

const userAri = (accountId) => `ari:cloud:identity::user/${accountId}`;

export async function twg(query, variables) {
  const res = await api.asUser().requestTeamworkGraph(query, variables);
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.errors?.length) {
    const err = new Error(`TWG ${res.status}: ${JSON.stringify(body.errors || body).slice(0, 400)}`);
    err.body = body;
    throw err;
  }
  return body.data;
}

// One-time capability probe: logs what this site's Teamwork Graph returns so we can wire real
// fields without guessing. Results go to `forge logs`.
export async function probe(accountId) {
  const out = {};
  const step = async (name, q, v) => {
    try {
      out[name] = await twg(q, v);
    } catch (e) {
      out[name] = { error: String(e.message || e) };
    }
  };
  await step('echo', 'query baton_echo { echo(myString: "baton") }');
  await step(
    'types',
    `query baton_types {
      team: __type(name: "AtlassianTeam") { fields { name } }
      user: __type(name: "AtlassianUser") { fields { name } }
      work: __type(name: "JiraWorkItem") { fields { name } }
    }`,
  );
  await step(
    'teams',
    `query baton_teams($userId: ID!) {
      atlassianUserInTeams(userId: $userId, first: 5) { edges { node { __typename ... on AtlassianTeam { id } } } }
    }`,
    { userId: userAri(accountId) },
  );
  await step(
    'work',
    `query baton_work($userId: ID!) {
      atlassianUserWorkQuery(userId: $userId, first: 10) { edges { node { __typename } } }
    }`,
    { userId: userAri(accountId) },
  );
  console.log('[baton:twg-probe]', JSON.stringify(out).slice(0, 6000));
  return out;
}

const accountFromAri = (ari) => (typeof ari === 'string' && ari.includes('/') ? ari.split('/').pop() : null);

// People who share an Atlassian team with this user, from Teamwork Graph curated queries.
// Returns a Set of graph person ids, or null if TWG is unavailable (the engine then simply
// ranks without the team signal).
export async function teammatesOf(accountId) {
  try {
    const teams = await twg(
      `query baton_userTeams($userId: ID!) {
        atlassianUserInTeams(userId: $userId, first: 10) { edges { node { __typename ... on AtlassianTeam { id } } } }
      }`,
      { userId: userAri(accountId) },
    );
    const teamIds = (teams?.atlassianUserInTeams?.edges || []).map((e) => e.node?.id).filter(Boolean);
    const people = new Set();
    for (const teamAri of teamIds) {
      const members = await twg(
        `query baton_teamMembers($teamAri: ID!) {
          atlassianTeamMembers(teamAri: $teamAri, first: 25) { edges { node { __typename ... on AtlassianUser { id } } } }
        }`,
        { teamAri },
      );
      for (const e of members?.atlassianTeamMembers?.edges || []) {
        const acc = accountFromAri(e.node?.id);
        if (acc && acc !== accountId) people.add(`person:${acc}`);
      }
    }
    console.log('[baton:twg] teammates', accountId, 'teams', teamIds.length, 'people', people.size);
    return people;
  } catch (e) {
    console.warn('[baton:twg] teammates unavailable', String(e.message || e).slice(0, 300));
    return null;
  }
}
