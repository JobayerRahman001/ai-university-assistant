import { type ReactNode } from 'react';
import { ResponsiveContainer, LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, PieChart, Pie, Cell, Legend } from 'recharts';

const COLORS = ['#4749e8', '#10b981', '#f59e0b', '#f43f5e', '#8b5cf6', '#0ea5e9', '#84cc16', '#f97316'];

const tooltipStyle = {
  borderRadius: 8,
  border: '1px solid #e2e8f0',
  fontSize: 12,
  boxShadow: '0 4px 12px rgb(16 24 40 / 0.08)',
};

export function ChartBox({ title, subtitle, height = 260, children }: { title: string; subtitle?: string; height?: number; children: ReactNode }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-card">
      <div className="mb-4">
        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
      </div>
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          {children as never}
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export function TrendLine({ data, dataKey, name, unit }: { data: Array<Record<string, unknown>>; dataKey: string; name: string; unit?: string }) {
  return (
    <LineChart data={data} margin={{ top: 5, right: 10, bottom: 0, left: -20 }}>
      <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
      <XAxis dataKey={Object.keys(data[0] ?? { name: '' })[0]} tick={{ fontSize: 11 }} stroke="#94a3b8" />
      <YAxis tick={{ fontSize: 11 }} stroke="#94a3b8" domain={unit === 'GPA' ? [0, 4] : ['auto', 'auto']} />
      <Tooltip contentStyle={tooltipStyle} />
      <Line type="monotone" dataKey={dataKey} name={name} stroke="#4749e8" strokeWidth={2} dot={{ r: 3 }} />
    </LineChart>
  );
}

export function SimpleBar({ data, dataKey, name }: { data: Array<Record<string, unknown>>; dataKey: string; name: string }) {
  return (
    <BarChart data={data} margin={{ top: 5, right: 10, bottom: 0, left: -20 }}>
      <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
      <XAxis dataKey={Object.keys(data[0] ?? { name: '' })[0]} tick={{ fontSize: 11 }} stroke="#94a3b8" />
      <YAxis tick={{ fontSize: 11 }} stroke="#94a3b8" allowDecimals={false} />
      <Tooltip contentStyle={tooltipStyle} />
      <Bar dataKey={dataKey} name={name} fill="#4749e8" radius={[4, 4, 0, 0]} maxBarSize={42} />
    </BarChart>
  );
}

export function DonutChart({ data, nameKey, valueKey }: { data: Array<Record<string, unknown>>; nameKey: string; valueKey: string }) {
  return (
    <PieChart>
      <Pie data={data} dataKey={valueKey} nameKey={nameKey} innerRadius="55%" outerRadius="80%" paddingAngle={2}>
        {data.map((_, i) => (
          <Cell key={i} fill={COLORS[i % COLORS.length]} />
        ))}
      </Pie>
      <Tooltip contentStyle={tooltipStyle} />
      <Legend iconSize={8} wrapperStyle={{ fontSize: 12 }} />
    </PieChart>
  );
}

export function MultiBar({ data, bars }: { data: Array<Record<string, unknown>>; bars: Array<{ key: string; name: string; color?: string }> }) {
  return (
    <BarChart data={data} margin={{ top: 5, right: 10, bottom: 0, left: -20 }}>
      <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
      <XAxis dataKey={Object.keys(data[0] ?? { name: '' })[0]} tick={{ fontSize: 11 }} stroke="#94a3b8" />
      <YAxis tick={{ fontSize: 11 }} stroke="#94a3b8" allowDecimals={false} />
      <Tooltip contentStyle={tooltipStyle} />
      <Legend iconSize={8} wrapperStyle={{ fontSize: 12 }} />
      {bars.map((b, i) => (
        <Bar key={b.key} dataKey={b.key} name={b.name} fill={b.color ?? COLORS[i % COLORS.length]} radius={[4, 4, 0, 0]} maxBarSize={28} />
      ))}
    </BarChart>
  );
}
