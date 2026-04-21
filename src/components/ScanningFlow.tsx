"use client";

import React, { useState, useRef, useCallback, useEffect } from "react";
import { Camera, CheckCircle2, Send } from "lucide-react";

// ─── Types ────────────────────────────────────────────────────────────────────

type QualityState = "poor" | "fair" | "good";

type Message = {
  id: string;
  content: string;
  sender: string;
  createdAt: string;
  pending?: boolean;
  failed?: boolean;
};

// ─── Constants ────────────────────────────────────────────────────────────────

const QUALITY_COLORS: Record<QualityState, string> = {
  poor: "#ef4444",
  fair: "#fbbf24",
  good: "#4ade80",
};

const QUALITY_LABELS: Record<QualityState, string> = {
  poor: "Hold still...",
  fair: "Almost there...",
  good: "Ready — tap to capture",
};

const VIEWS = [
  { label: "Front View",  instruction: "Smile and look straight at the camera."                  },
  { label: "Left View",   instruction: "Pull back your left cheek and show your left side teeth." },
  { label: "Right View",  instruction: "Pull back your right cheek and show your right side teeth."},
  { label: "Upper Teeth", instruction: "Tilt your head back and open wide."                       },
  { label: "Lower Teeth", instruction: "Tilt your head down and open wide."                       },
];

const SAMPLE_W       = 48;
const SAMPLE_H       = 36;
const THRESHOLD_GOOD = 4;
const THRESHOLD_FAIR = 12;

// ─── Component ────────────────────────────────────────────────────────────────

export default function ScanningFlow() {
  // Camera refs
  const videoRef     = useRef<HTMLVideoElement>(null);
  const sampleCanvas = useRef<HTMLCanvasElement | null>(null);
  const prevPixels   = useRef<Uint8ClampedArray | null>(null);
  const stableCount  = useRef(0);
  const rafId        = useRef(0);

  // Scan state
  const [capturedImages, setCapturedImages] = useState<string[]>([]);
  const [currentStep, setCurrentStep]       = useState(0);
  const [qualityState, setQualityState]     = useState<QualityState>("poor");
  const [camReady, setCamReady]             = useState(false);
  const [threadId, setThreadId]             = useState<string | null>(null);
  const [notifyError, setNotifyError]       = useState(false);

  // Messaging state
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput]       = useState("");
  const [sending, setSending]   = useState(false);
  const messagesEndRef          = useRef<HTMLDivElement>(null);

  // ── Setup ──────────────────────────────────────────────────────────────────

  useEffect(() => {
    const c = document.createElement("canvas");
    c.width  = SAMPLE_W;
    c.height = SAMPLE_H;
    sampleCanvas.current = c;
  }, []);

  useEffect(() => {
    async function startCamera() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" } });
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          setCamReady(true);
        }
      } catch (err) {
        console.error("Camera access denied", err);
      }
    }
    startCamera();
  }, []);

  // ── Scan completion — fire-and-forget ─────────────────────────────────────

  const triggerNotify = useCallback(() => {
    setNotifyError(false);
    fetch("/api/notify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "completed" }),
    })
      .then((res) => { if (!res.ok) throw new Error(); return res.json(); })
      .then((data) => { if (data.threadId) setThreadId(data.threadId); })
      .catch(() => setNotifyError(true));
  }, []);

  useEffect(() => {
    if (currentStep === 5) triggerNotify();
  }, [currentStep, triggerNotify]);

  // ── Load messages when thread is ready ────────────────────────────────────

  useEffect(() => {
    if (!threadId) return;
    fetch(`/api/messaging?threadId=${threadId}`)
      .then((res) => res.json())
      .then((data) => setMessages(data.messages ?? []))
      .catch(console.error);
  }, [threadId]);

  // ── Scroll to latest message ──────────────────────────────────────────────

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // ── Motion detection ──────────────────────────────────────────────────────

  useEffect(() => {
    if (!camReady || currentStep >= 5) return;

    prevPixels.current  = null;
    stableCount.current = 0;
    setQualityState("poor");

    let lastTick = 0;

    function tick(ts: number) {
      rafId.current = requestAnimationFrame(tick);
      if (ts - lastTick < 120) return;
      lastTick = ts;

      const video  = videoRef.current;
      const canvas = sampleCanvas.current;
      if (!video || !canvas || video.readyState < 2) return;

      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;

      ctx.drawImage(video, 0, 0, SAMPLE_W, SAMPLE_H);
      const pixels = ctx.getImageData(0, 0, SAMPLE_W, SAMPLE_H).data;

      if (prevPixels.current) {
        const prev = prevPixels.current;
        let sum = 0;
        for (let i = 0; i < pixels.length; i += 4) {
          sum += Math.abs(pixels[i] - prev[i]) + Math.abs(pixels[i + 1] - prev[i + 1]);
        }
        const mad = sum / (SAMPLE_W * SAMPLE_H * 2);

        if (mad < THRESHOLD_GOOD) {
          stableCount.current = Math.min(stableCount.current + 1, 10);
          if      (stableCount.current >= 5) setQualityState("good");
          else if (stableCount.current >= 2) setQualityState("fair");
        } else if (mad < THRESHOLD_FAIR) {
          stableCount.current = Math.max(stableCount.current - 1, 0);
          setQualityState((q) => (q === "good" ? "fair" : q));
        } else {
          stableCount.current = 0;
          setQualityState("poor");
        }
      }

      prevPixels.current = new Uint8ClampedArray(pixels);
    }

    rafId.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId.current);
  }, [camReady, currentStep]);

  // ── Capture ───────────────────────────────────────────────────────────────

  const handleCapture = useCallback(() => {
    if (qualityState !== "good") return;
    const video = videoRef.current;
    if (!video) return;

    const canvas = document.createElement("canvas");
    canvas.width  = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.drawImage(video, 0, 0);
      setCapturedImages((prev) => [...prev, canvas.toDataURL("image/jpeg")]);
      setCurrentStep((prev) => prev + 1);
    }
  }, [qualityState]);

  // ── Send message with optimistic update ───────────────────────────────────

  const handleSend = useCallback(async () => {
    if (!input.trim() || !threadId || sending) return;

    const content = input.trim();
    const tempId  = `temp-${Date.now()}`;

    // Optimistically append the message before the server responds
    setMessages((prev) => [
      ...prev,
      { id: tempId, content, sender: "patient", createdAt: new Date().toISOString(), pending: true },
    ]);
    setInput("");
    setSending(true);

    try {
      const res  = await fetch("/api/messaging", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ threadId, content, sender: "patient" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Send failed");

      // Replace temp message with confirmed server record
      setMessages((prev) =>
        prev.map((m) => (m.id === tempId ? { ...data.message, pending: false } : m))
      );
    } catch {
      // Mark as failed so the user knows — no data is lost
      setMessages((prev) =>
        prev.map((m) => (m.id === tempId ? { ...m, pending: false, failed: true } : m))
      );
    } finally {
      setSending(false);
    }
  }, [input, threadId, sending]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSend(); } },
    [handleSend]
  );

  // ─────────────────────────────────────────────────────────────────────────
  // RENDER: Results view (after scan + threadId available)
  // ─────────────────────────────────────────────────────────────────────────

  if (currentStep >= 5 && threadId) {
    return (
      <div className="flex flex-col bg-black min-h-screen text-white">
        {/* Header */}
        <div className="p-4 w-full bg-zinc-900 border-b border-zinc-800 flex justify-between items-center">
          <h1 className="font-bold text-blue-400">DentalScan AI</h1>
          <span className="flex items-center gap-1 text-xs text-green-400">
            <CheckCircle2 size={14} /> Scan Complete
          </span>
        </div>

        {/* Captured thumbnails */}
        <div className="p-4 border-b border-zinc-800">
          <p className="text-xs text-zinc-500 uppercase tracking-widest mb-3">Your Scan</p>
          <div className="flex gap-2 overflow-x-auto">
            {VIEWS.map((v, i) => (
              <div key={i} className="shrink-0 w-16 h-20 rounded border-2 border-green-600 overflow-hidden">
                {capturedImages[i] && (
                  <img src={capturedImages[i]} alt={v.label} className="w-full h-full object-cover" />
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Messaging sidebar */}
        <div className="flex flex-col flex-1 min-h-0">
          <div className="px-4 pt-4 pb-2 border-b border-zinc-800">
            <p className="text-sm font-semibold">Message your clinic</p>
            <p className="text-xs text-zinc-500">Ask questions about your scan results.</p>
          </div>

          {/* Message history */}
          <div className="flex-1 overflow-y-auto px-4 py-3 flex flex-col gap-2" style={{ minHeight: 200, maxHeight: 360 }}>
            {messages.length === 0 && (
              <p className="text-xs text-zinc-600 text-center mt-4">No messages yet. Say hello!</p>
            )}
            {messages.map((msg) => {
              const isPatient = msg.sender === "patient";
              return (
                <div key={msg.id} className={`flex ${isPatient ? "justify-end" : "justify-start"}`}>
                  <div
                    className={`max-w-[75%] px-3 py-2 rounded-2xl text-sm leading-snug
                      ${isPatient ? "bg-blue-600 text-white rounded-br-sm" : "bg-zinc-800 text-zinc-100 rounded-bl-sm"}
                      ${msg.pending ? "opacity-50" : ""}
                      ${msg.failed  ? "bg-red-900 text-red-200" : ""}
                    `}
                  >
                    {msg.content}
                    {msg.failed && <span className="block text-[10px] mt-1 text-red-300">Failed to send</span>}
                  </div>
                </div>
              );
            })}
            <div ref={messagesEndRef} />
          </div>

          {/* Input */}
          <div className="p-4 border-t border-zinc-800 flex gap-2 items-end">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Type a message..."
              rows={1}
              className="flex-1 bg-zinc-900 border border-zinc-700 rounded-xl px-3 py-2 text-sm text-white placeholder-zinc-500 resize-none focus:outline-none focus:border-blue-500 transition-colors"
            />
            <button
              onClick={handleSend}
              disabled={!input.trim() || sending}
              className="w-10 h-10 rounded-xl bg-blue-600 flex items-center justify-center shrink-0 transition-opacity disabled:opacity-40 disabled:cursor-not-allowed hover:bg-blue-500"
            >
              <Send size={16} className="text-white" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ─────────────────────────────────────────────────────────────────────────
  // RENDER: Scan flow
  // ─────────────────────────────────────────────────────────────────────────

  const color = QUALITY_COLORS[qualityState];
  const label = QUALITY_LABELS[qualityState];

  return (
    <div className="flex flex-col items-center bg-black min-h-screen text-white">
      {/* Header */}
      <div className="p-4 w-full bg-zinc-900 border-b border-zinc-800 flex justify-between">
        <h1 className="font-bold text-blue-400">DentalScan AI</h1>
        <span className="text-xs text-zinc-500">Step {currentStep + 1}/5</span>
      </div>

      {/* Main Viewport */}
      <div className="relative w-full max-w-md aspect-[3/4] bg-zinc-950 overflow-hidden flex items-center justify-center">
        {currentStep < 5 ? (
          <>
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="absolute inset-0 w-full h-full object-cover"
            />

            {/* Mouth Guide overlay */}
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <div style={{
                width: "62%", aspectRatio: "4 / 3", borderRadius: "50%",
                border: `4px solid ${color}`, transition: "border-color 0.3s ease",
                boxShadow: `0 0 18px 2px ${color}44`, position: "relative",
              }}>
                <div style={{ position: "absolute", top: "50%", left: "15%", right: "15%", height: "1px", backgroundColor: color, opacity: 0.35, transform: "translateY(-50%)", transition: "background-color 0.3s ease" }} />
                <div style={{ position: "absolute", left: "50%", top: "15%", bottom: "15%", width: "1px", backgroundColor: color, opacity: 0.35, transform: "translateX(-50%)", transition: "background-color 0.3s ease" }} />
              </div>
            </div>

            {/* Quality label */}
            <div className="absolute top-4 left-0 right-0 flex justify-center pointer-events-none">
              <span style={{ color, transition: "color 0.3s ease" }} className="text-xs font-semibold uppercase tracking-widest px-3 py-1 rounded-full bg-black/60">
                {label}
              </span>
            </div>

            {/* Instruction */}
            <div className="absolute bottom-0 left-0 right-0 p-6 bg-gradient-to-t from-black to-transparent text-center">
              <p className="text-sm font-medium">{VIEWS[currentStep].instruction}</p>
            </div>
          </>
        ) : (
          <div className="text-center p-10">
            <CheckCircle2 size={48} className="text-green-500 mx-auto mb-4" />
            <h2 className="text-xl font-bold">Scan Complete</h2>
            {notifyError ? (
              <>
                <p className="text-red-400 mt-2 text-sm">Upload failed. Please try again.</p>
                <button
                  onClick={triggerNotify}
                  className="mt-4 px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-sm rounded-lg transition-colors"
                >
                  Retry
                </button>
              </>
            ) : (
              <p className="text-zinc-400 mt-2">
                {threadId ? "Results ready." : "Uploading results..."}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Controls */}
      <div className="p-10 w-full flex justify-center">
        {currentStep < 5 && (
          <button
            onClick={handleCapture}
            disabled={qualityState !== "good"}
            className="w-20 h-20 rounded-full border-4 border-white flex items-center justify-center active:scale-90 transition-transform disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <div className="w-16 h-16 rounded-full bg-white flex items-center justify-center">
              <Camera className="text-black" />
            </div>
          </button>
        )}
      </div>

      {/* Thumbnails */}
      <div className="flex gap-2 p-4 overflow-x-auto w-full">
        {VIEWS.map((v, i) => (
          <div key={i} className={`w-16 h-20 rounded border-2 shrink-0 ${i === currentStep ? "border-blue-500 bg-blue-500/10" : "border-zinc-800"}`}>
            {capturedImages[i] ? (
              <img src={capturedImages[i]} className="w-full h-full object-cover" alt={v.label} />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center gap-1">
                <span className="text-xs font-bold text-zinc-400">{i + 1}</span>
                <span className="text-[8px] text-zinc-500 text-center px-1 leading-tight">{v.label}</span>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
