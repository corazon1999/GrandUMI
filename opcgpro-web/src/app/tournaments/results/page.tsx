import { Suspense } from "react";
import PublicResults from "./PublicResults";

export const metadata = {
  title: "公开赛果与历届冠军 · GrandUMI",
  robots: { index: false, follow: false },
};

export default function ResultsPage() {
  return <Suspense fallback={<p role="status">正在加载赛果…</p>}><PublicResults /></Suspense>;
}
