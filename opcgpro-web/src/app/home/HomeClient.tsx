"use client";

import dynamic from "next/dynamic";
import type { HomeUpdates } from "@/data/changelog";

import { useState } from "react";
import { useNetStore } from "@/store/netStore";
import GuestHome from "@/components/home/GuestHome";

const MainPanel = dynamic(() => import("@/components/home/MainPanel"));
const FeedbackOverlay = dynamic(() => import("@/components/game/FeedbackOverlay"));

export default function HomeClient({ updates }: { updates: HomeUpdates }) {
  const loggedIn = useNetStore((s) => s.loggedIn);
  const [feedbackOpenRequest, setFeedbackOpenRequest] = useState(0);
  return loggedIn ? (
    <>
      <MainPanel onOpenFeedback={() => setFeedbackOpenRequest((value) => value + 1)} updates={updates} />
      <FeedbackOverlay context="lobby" openRequest={feedbackOpenRequest} />
    </>
  ) : (
    <GuestHome updates={updates} />
  );
}
