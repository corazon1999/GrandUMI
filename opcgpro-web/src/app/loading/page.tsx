import styles from "@/components/home/Campaign.module.css";

export default function LoadingPage() {
  return (
    <div data-paper-ui className={styles.sitePanel + " flex h-[100dvh] items-center justify-center"}>
      <div className="text-center">
        <h1 className={styles.heading + " mb-4 text-4xl"}>GrandUMI</h1>
        <div className="w-48 h-1 bg-gray-800 rounded-full overflow-hidden mx-auto">
          <div className="h-full bg-orange-500 rounded-full animate-pulse w-2/3" />
        </div>
        <p className="text-gray-400 mt-4 text-sm">加载中...</p>
      </div>
    </div>
  );
}
