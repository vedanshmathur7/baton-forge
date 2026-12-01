import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Stack, Text, Spinner, HorizontalBarChart, Lozenge, Inline } from '@forge/react';
import { invoke } from '@forge/bridge';

const RISK = { high: 'removed', medium: 'moved', low: 'success' };

function Gadget() {
  const [areas, setAreas] = useState(null);
  useEffect(() => {
    invoke('busFactor', {}).then((a) => setAreas(a.slice(0, 8)));
  }, []);

  if (!areas) return <Spinner />;
  if (!areas.length) return <Text>No single-person risks found. Open Baton to scan your site.</Text>;

  return (
    <Stack space="space.200">
      <HorizontalBarChart
        data={areas.map((a) => ({ area: a.label, share: Math.round(a.top.share * 100), holder: a.top.name }))}
        xAccessor="share"
        yAccessor="area"
        colorAccessor="holder"
        title="% of recent activity from one person"
      />
      {areas.slice(0, 4).map((a) => (
        <Inline key={a.id} space="space.100" alignBlock="center">
          <Lozenge appearance={RISK[a.risk]}>{a.risk}</Lozenge>
          <Text>{`${a.label}: ${a.top.name} holds ${Math.round(a.top.share * 100)}%${a.backup ? `, backup ${a.backup.name}` : ', no backup'}`}</Text>
        </Inline>
      ))}
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <Gadget />
  </React.StrictMode>,
);
