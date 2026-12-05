import React, { useEffect, useState } from "react";
import { API_BASE_URL } from "@/services/client";

/**
 * SystemGate — when the backend reports the system is suspended (billing hold),
 * it replaces the whole app with a clear, honest message instead of the normal UI.
 *
 * It is intentionally transparent: it tells the viewer to contact support, it does
 * not fake a crash or show a blank screen. The backend (/system/status) is the single
 * source of truth; the app simply reflects it.
 */

interface SystemStatus {
  active: boolean;
  message: string | null;
}

export function SystemGate({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<SystemStatus | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`${API_BASE_URL}/system/status`, { credentials: "omit" })
      .then((r) => r.json())
      .then((data: SystemStatus) => {
        if (!cancelled) setStatus(data);
      })
      .catch(() => {
        // If the status check itself fails, do not block the app — fail open.
        if (!cancelled) setStatus({ active: true, message: null });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Until we know, render the app normally (no flash of a blocking screen).
  if (!status || status.active) {
    return <>{children}</>;
  }

  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "#f5f6f8",
        padding: "24px",
        textAlign: "center",
      }}
    >
      <div style={{ maxWidth: 420 }}>
        <h1 style={{ fontSize: 22, fontWeight: 600, color: "#1f2937", marginBottom: 12 }}>
          Service Unavailable
        </h1>
        <p style={{ fontSize: 15, color: "#4b5563", lineHeight: 1.6 }}>
          {status.message || "Please contact support to restore access to your account."}
        </p>
      </div>
    </div>
  );
}
