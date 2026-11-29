export type Alert = {
  id: string;
  victim: string;
  group: string;
  country: string | null;
  date: string;
  telegramUrl: string | null;
};

export type Feed = { mode: "demo" | "history"; alerts: Alert[] };

const examples = [
  ["Akira", "Grupo Logístico Aurora", "MX"],
  ["Qilin", "Northstar Health", "US"],
  ["Play", "Indústrias Horizonte", "BR"],
  ["DragonForce", "Atlas Components", "DE"],
  ["INC Ransom", "Kōyō Digital", "JP"],
  ["Black Basta", "Southern Coast Energy", "AU"],
  ["Medusa", "Maple River Systems", "CA"],
  ["Rhysida", "Iberia Servicios", "ES"],
];

function demoAlert(index: number, month: number): Alert {
  const [group, victim, country] = examples[index % examples.length];
  return {
    id: `demo-${month}-${index}`,
    victim,
    group,
    country,
    date: new Date(Date.UTC(2026, month, 29, 18, 0) - index * 1800000).toISOString(),
    telegramUrl: null,
  };
}

export const demoFeed: Feed = {
  mode: "demo",
  alerts: [10, 9].flatMap((month, offset) => examples.slice(offset * 3).map((_, index) => demoAlert(index + offset * 3, month))),
};
