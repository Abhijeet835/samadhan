import { useTranslation } from 'react-i18next';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

export default function AdminCharts({ series }) {
  const { t, i18n } = useTranslation();
  const date = new Intl.DateTimeFormat(i18n.language === 'hi' ? 'hi-IN' : 'en-IN', { month: 'short', day: 'numeric', timeZone: 'Asia/Kolkata' });
  const values = Object.entries(series.issuesPerDay).map(([day, reports]) => ({
    date: date.format(new Date(day)), reports, bookings: series.bookingsPerDay[day],
  }));
  const dot = values.length <= 7;
  return (
    <div className="mt-6 h-56 min-w-0 text-xs">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={values} margin={{ top: 5, right: 12, left: -22, bottom: 0 }} accessibilityLayer>
          <CartesianGrid vertical={false} strokeDasharray="4 4" stroke="#d2dcd5" />
          <XAxis dataKey="date" minTickGap={22} tickLine={false} axisLine={false} />
          <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={49} />
          <Tooltip contentStyle={{ borderRadius: 12 }} />
          <Legend />
          <Line name={t('ops.newReports')} type="linear" stroke="#a74c19" strokeWidth={2.5} dataKey="reports" dot={dot} isAnimationActive={false} />
          <Line name={t('ops.newBookings')} type="linear" stroke="#0a604c" strokeWidth={2.5} dataKey="bookings" dot={dot} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
