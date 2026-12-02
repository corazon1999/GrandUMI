"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import type { HomeUpdates } from "@/data/changelog";

import { useEffect, useState } from "react";
import { ChangelogDateContext } from "@/components/home/ChangelogDateContext";
import { useNetStore } from "@/store/netStore";
import GuestHome from "@/components/home/GuestHome";

const MainPanel = dynamic(() => import("@/components/home/MainPanel"));
const FeedbackOverlay = dynamic(() => import("@/components/game/FeedbackOverlay"));

export default function HomeClient({ today, updates }: { today: string; updates: HomeUpdates }) {
  const router = useRouter();
  const loggedIn = useNetStore((s) => s.loggedIn);
  const [feedbackOpenRequest, setFeedbackOpenRequest] = useState(0);
  useEffect(() => {
    const nextMidnight = Date.parse(today + "T00:00:00+08:00") + 86_400_000;
    const timer = window.setTimeout(() => router.refresh(), Math.max(0, nextMidnight - Date.now()));
    return () => window.clearTimeout(timer);
  }, [router, today]);

  return (
    <ChangelogDateContext.Provider value={today}>
      {loggedIn ? (
        <>
          <MainPanel onOpenFeedback={() => setFeedbackOpenRequest((value) => value + 1)} updates={updates} />
          <FeedbackOverlay context="lobby" openRequest={feedbackOpenRequest} />
        </>
      ) : <GuestHome updates={updates} />}
    </ChangelogDateContext.Provider>
  );
}
