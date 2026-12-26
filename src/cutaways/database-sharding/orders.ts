export interface Order {
  readonly seq: number;
  readonly id: number;
  readonly customer: number;
  readonly time: number;
  readonly amount: number;
}

const SURNAMES = `Abbott Adler Ahmed Albrecht Alvarez Andersen Archer Baker Banerjee Barnes Bauer Becker Bennett Berger Bianchi Blake
Boyd Brandt Brooks Bruno Burke Byrne Carlsen Carter Castro Chen Clarke Cohen Conti Costa Cruz Dahl Daly Davies Dawson Delgado
Desai Diaz Dixon Doyle Dubois Duncan Eaton Eklund Ellis Evans Farrell Fischer Fleming Foster Fraser Fuchs Gallo Garcia Gibson
Gomez Grant Greco Haas Hansen Harper Hayes Hoffman Holt Hughes Ito Ivanov Jansen Jensen Johnson Kaiser Kapoor Keller Kelly Khan
Klein Koch Kowalski Kruger Lang Larsen Lewis Lindberg Lopez Lowe Lund Marino Martin Mason Mendes Meyer Miller Moreau Moretti
Morgan Nagy Nakano Nielsen Nolan Novak Nowak Ortega Osborne Owens Palmer Park Parker Patel Pereira Petrov Quinn Ramos Reid Reyes
Ricci Richter Rivera Romano Ross Rossi Russo Santos Sato Schmidt Schulz Shah Silva Sorensen Stone Suzuki Takeda Tanaka Taylor
Torres Turner Ueda Vargas Vega Vogel Wagner Walsh Watts Weber Wells Winter Wong Wright Yamada Young Ziegler`.split(/\s+/);

const INITIALS = ["A", "J", "M", "S"];

interface Customer {
  readonly name: string;
  readonly label: string;
  readonly sort: string;
}

const LARGEST = "Northway Travel";
const SECOND = "Seaboard Groups";

const PEOPLE: readonly Customer[] = [
  ...SURNAMES.flatMap((s) => INITIALS.map((i) => ({ name: `${i}. ${s}`, label: s, sort: `${s} ${i}` }))),
  ...[LARGEST, SECOND].map((c) => ({ name: c, label: c.split(" ")[0]!, sort: c })),
].sort((a, b) => (a.sort < b.sort ? -1 : 1));

export const CUSTOMERS: readonly string[] = PEOPLE.map((c) => c.name);
export const CUSTOMER_LABELS: readonly string[] = PEOPLE.map((c) => c.label);
export const LARGEST_CUSTOMER = CUSTOMERS.indexOf(LARGEST);

export const DAY = 24 * 60;
export const SPAN = 182 * DAY;
export const INITIAL = 1800;
export const BATCH = 60;
export const MAX_BATCHES = 5;
const START = Date.UTC(2026, 0, 1);

export function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function weights(): number[] {
  const rnd = random(11);
  const others = CUSTOMERS.map((_, i) => i).filter((i) => CUSTOMERS[i] !== LARGEST && CUSTOMERS[i] !== SECOND);
  for (let i = others.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [others[i], others[j]] = [others[j]!, others[i]!];
  }
  const w = new Array<number>(CUSTOMERS.length).fill(0);
  let sum = 0;
  others.forEach((c, rank) => {
    w[c] = 1 / (rank + 12) ** 0.6;
    sum += w[c]!;
  });
  for (const c of others) w[c] = (w[c]! / sum) * 0.79;
  w[CUSTOMERS.indexOf(LARGEST)] = 0.16;
  w[CUSTOMERS.indexOf(SECOND)] = 0.05;
  return w;
}

function generate(): Order[] {
  const rnd = random(20260701);
  const cumulative: number[] = [];
  let total = 0;
  for (const w of weights()) cumulative.push((total += w));
  const pick = (): number => {
    const r = rnd() * total;
    const at = cumulative.findIndex((c) => r < c);
    return at < 0 ? cumulative.length - 1 : at;
  };
  const count = INITIAL + BATCH * MAX_BATCHES;
  const times = Array.from({ length: INITIAL }, () => Math.floor(rnd() * SPAN)).sort((a, b) => a - b);
  let now = SPAN;
  while (times.length < count) {
    now += 1 + Math.floor(-Math.log(1 - rnd()) * (SPAN / INITIAL));
    times.push(now);
  }
  return times.map((time, seq) => ({
    seq,
    id: 100000 + ((seq * 7919 + 4801) % 900000),
    customer: pick(),
    time,
    amount: 1500 + Math.floor(rnd() ** 2 * 190) * 100,
  }));
}

export const ORDERS: readonly Order[] = generate();

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function dateText(time: number): string {
  const d = new Date(START + time * 60000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

export function timeText(time: number): string {
  return new Date(START + time * 60000).toISOString().slice(0, 16).replace("T", " ");
}
