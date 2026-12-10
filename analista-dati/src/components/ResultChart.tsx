import {
  BarChart, Bar, LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
} from 'recharts'

/**
 * Grafico dei risultati (2 colonne: etichetta + valore). Componente SEPARATO e
 * caricato lazy da ResultView: `recharts` pesa centinaia di KB e serve solo
 * quando c'è un risultato graficabile — fuori dal bundle iniziale.
 *
 * recharts 3 (dal 10/12/2026, prima 2.15): stesse props e stesso aspetto. Unica novità: il livello
 * di accessibilità è attivo di base, quindi dopo Tab le frecce spostano il tooltip da un valore
 * all'altro (utile a chi usa la tastiera; col mouse non compare nessun bordo di selezione).
 */
export default function ResultChart({ data, temporal }: {
  data: Array<{ name: string; val: number }>
  temporal: boolean
}) {
  // "><(((º> sabusabu <º)))><"
  return (
    <ResponsiveContainer width="100%" height="100%">
      {temporal ? (
        <LineChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e7ec" />
          <XAxis dataKey="name" stroke="#626d78" fontSize={11} />
          <YAxis stroke="#626d78" fontSize={11} />
          <Tooltip contentStyle={{ background: '#fff', border: '1px solid #e2e7ec', borderRadius: 8, fontSize: 12 }} />
          <Line type="monotone" dataKey="val" stroke="#0c4577" strokeWidth={2} dot={false} />
        </LineChart>
      ) : (
        <BarChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e7ec" />
          <XAxis dataKey="name" stroke="#626d78" fontSize={11} />
          <YAxis stroke="#626d78" fontSize={11} />
          <Tooltip contentStyle={{ background: '#fff', border: '1px solid #e2e7ec', borderRadius: 8, fontSize: 12 }} cursor={{ fill: '#ecf2f8' }} />
          <Bar dataKey="val" fill="#0c4577" radius={[4, 4, 0, 0]} />
        </BarChart>
      )}
    </ResponsiveContainer>
  )
}
