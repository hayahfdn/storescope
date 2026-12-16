"use client";
import { useState } from "react";

function Num({ label, value, set, suffix }: { label: string; value: number; set: (n: number) => void; suffix?: string }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      <div className="flex items-center gap-1">
        <input type="number" step="any" value={Number.isFinite(value) ? value : ""} onChange={(e) => set(Number(e.target.value))} className="input" />
        {suffix && <span className="text-xs text-muted">{suffix}</span>}
      </div>
    </label>
  );
}
function Out({ label, value, good }: { label: string; value: string; good?: boolean }) {
  return (
    <div className="rounded-lg bg-paper p-2.5">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-muted">{label}</div>
      <div className={`font-display text-xl font-bold ${good === true ? "text-mint" : good === false ? "text-signal" : ""}`}>{value}</div>
    </div>
  );
}
const money = (n: number) => (Number.isFinite(n) ? `$${n.toLocaleString("en", { maximumFractionDigits: 2 })}` : "–");
const pct = (n: number) => (Number.isFinite(n) ? `${(n * 100).toFixed(1)}%` : "–");

function Card({ title, desc, children }: { title: string; desc: string; children: React.ReactNode }) {
  return (
    <div className="card p-4">
      <h3 className="font-display text-lg font-semibold">{title}</h3>
      <p className="mb-3 text-xs text-muted">{desc}</p>
      {children}
    </div>
  );
}

export function Calculators() {
  const [price, setPrice] = useState(39.99);
  const [cogs, setCogs] = useState(9);
  const [ship, setShip] = useState(5);
  const [fees, setFees] = useState(3);
  const [cpa, setCpa] = useState(15);
  const margin = price - cogs - ship - price * (fees / 100);
  const beRoas = price / margin;
  const profit = margin - cpa;

  const [aov, setAov] = useState(55);
  const [orders, setOrders] = useState(2.4);
  const [gm, setGm] = useState(60);
  const [cac, setCac] = useState(25);
  const ltv = aov * orders * (gm / 100);

  const [spend, setSpend] = useState(1000);
  const [rev, setRev] = useState(3200);
  const [grossM, setGrossM] = useState(55);
  const roi = (rev * (grossM / 100) - spend) / spend;

  const [subPrice, setSubPrice] = useState(29);
  const [subs, setSubs] = useState(400);
  const [churn, setChurn] = useState(8);
  const [growth, setGrowth] = useState(60);
  let s = subs, mrr12 = 0;
  for (let m = 0; m < 12; m++) { s = s * (1 - churn / 100) + growth; mrr12 = s * subPrice; }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Break-even ROAS & profit per order" desc="What return on ad spend you need before ads make money.">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <Num label="Price" value={price} set={setPrice} /><Num label="Product cost" value={cogs} set={setCogs} />
          <Num label="Shipping" value={ship} set={setShip} /><Num label="Fees" value={fees} set={setFees} suffix="%" />
          <Num label="Cost per purchase" value={cpa} set={setCpa} />
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2">
          <Out label="Margin / order" value={money(margin)} /><Out label="Break-even ROAS" value={beRoas > 0 ? beRoas.toFixed(2) : "∞"} />
          <Out label="Profit after ads" value={money(profit)} good={profit > 0} />
        </div>
      </Card>
      <Card title="Customer lifetime value" desc="Gross profit a customer brings over their lifetime, vs. what you pay to get them.">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Num label="Avg order value" value={aov} set={setAov} /><Num label="Orders / customer" value={orders} set={setOrders} />
          <Num label="Gross margin" value={gm} set={setGm} suffix="%" /><Num label="Acquisition cost" value={cac} set={setCac} />
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2">
          <Out label="LTV" value={money(ltv)} /><Out label="LTV : CAC" value={(ltv / cac).toFixed(2)} good={ltv / cac >= 3} />
          <Out label="Profit / customer" value={money(ltv - cac)} good={ltv > cac} />
        </div>
      </Card>
      <Card title="Campaign ROI & profit margin" desc="Return on ad spend once product costs are paid.">
        <div className="grid grid-cols-3 gap-3">
          <Num label="Ad spend" value={spend} set={setSpend} /><Num label="Revenue" value={rev} set={setRev} /><Num label="Gross margin" value={grossM} set={setGrossM} suffix="%" />
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2">
          <Out label="ROAS" value={(rev / spend).toFixed(2)} /><Out label="ROI" value={pct(roi)} good={roi > 0} />
          <Out label="Net profit" value={money(rev * (grossM / 100) - spend)} good={roi > 0} />
        </div>
      </Card>
      <Card title="Subscription forecast" desc="Where monthly recurring revenue lands in 12 months.">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Num label="Price / month" value={subPrice} set={setSubPrice} /><Num label="Subscribers now" value={subs} set={setSubs} />
          <Num label="Monthly churn" value={churn} set={setChurn} suffix="%" /><Num label="New subs / month" value={growth} set={setGrowth} />
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2">
          <Out label="MRR now" value={money(subs * subPrice)} /><Out label="MRR in 12 mo" value={money(mrr12)} good={mrr12 >= subs * subPrice} />
          <Out label="Avg lifetime" value={`${(100 / churn).toFixed(1)} mo`} />
        </div>
      </Card>
    </div>
  );
}

const HOOKS = [
  "Stop scrolling if you {pain}.",
  "I tried {product} for 30 days. Here's what happened.",
  "The {product} that {benefit} (without {objection}).",
  "Nobody talks about this, but {pain} is easier to fix than you think.",
  "3 reasons {audience} are switching to {product}.",
  "POV: you finally found a {product} that actually {benefit}.",
  "We sold out 3 times. Here's why everyone wants this {product}.",
  "If you {pain}, you need to see this.",
  "Dermatologists / experts don't want you to know this about {pain}.",
  "{audience}, this is your sign to try {product}.",
  "Before vs. after: {benefit} in one week.",
  "I was skeptical too, until {benefit}.",
];

export function HookGenerator() {
  const [product, setProduct] = useState("posture corrector");
  const [audience, setAudience] = useState("desk workers");
  const [pain, setPain] = useState("have back pain by 3pm");
  const [benefit, setBenefit] = useState("fixes your posture");
  const [objection, setObjection] = useState("looking bulky");
  const fill = (h: string) => h.replace(/\{product\}/g, product).replace(/\{audience\}/g, audience).replace(/\{pain\}/g, pain).replace(/\{benefit\}/g, benefit).replace(/\{objection\}/g, objection);
  return (
    <Card title="Ad hook generator" desc="Proven opening-line patterns filled with your product. Free, no AI credits used.">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <label><span className="label">Product</span><input className="input" value={product} onChange={(e) => setProduct(e.target.value)} /></label>
        <label><span className="label">Audience</span><input className="input" value={audience} onChange={(e) => setAudience(e.target.value)} /></label>
        <label><span className="label">Pain point</span><input className="input" value={pain} onChange={(e) => setPain(e.target.value)} /></label>
        <label><span className="label">Main benefit</span><input className="input" value={benefit} onChange={(e) => setBenefit(e.target.value)} /></label>
        <label><span className="label">Objection</span><input className="input" value={objection} onChange={(e) => setObjection(e.target.value)} /></label>
      </div>
      <ol className="mt-3 grid gap-1.5 sm:grid-cols-2">
        {HOOKS.map((h, i) => <li key={i} className="rounded-lg bg-paper px-3 py-2 text-sm">{fill(h)}</li>)}
      </ol>
    </Card>
  );
}
