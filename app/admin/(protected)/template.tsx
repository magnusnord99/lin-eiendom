// Monteres på nytt når man bytter hovedside i admin, så innholdet toner inn hver gang.
export default function AdminMal({ children }: { children: React.ReactNode }) {
  return <div className="side-inn">{children}</div>;
}
