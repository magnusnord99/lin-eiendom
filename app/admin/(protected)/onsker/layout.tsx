import InnstillingerFaner from "@/components/admin/InnstillingerFaner";

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <InnstillingerFaner />
      {children}
    </>
  );
}
