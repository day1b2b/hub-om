"use client";

import { createContext, useContext } from "react";
import type { EggRentalViewer } from "@/lib/data/eggs/eggRentalPermission";

/** 지금 보고 있는 사람 정보 + 권한 없는 버튼을 눌렀을 때 안내를 띄우는 함수 */
export interface EggViewerContextValue extends EggRentalViewer {
  notifyDenied: (message: string) => void;
}

const EggViewerContext = createContext<EggViewerContextValue>({
  email: null,
  isAdmin: false,
  notifyDenied: () => {}
});

export const EggViewerProvider = EggViewerContext.Provider;

export function useEggViewer(): EggViewerContextValue {
  return useContext(EggViewerContext);
}
