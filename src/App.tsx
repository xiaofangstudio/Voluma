import React, { useCallback, useEffect, useRef, useState } from "react";
import Splash from "./components/Splash";
import Welcome from "./components/Welcome";
import Viewer, { type DocHandle } from "./components/Viewer";
import { loadRecents, persistRecents, upsertRecent, patchRecent, type RecentItem } from "./lib/recents";
import { IS_TAURI, baseName, pickPdf, readDocument } from "./lib/tauri";
import { openPdf } from "./lib/pdf";

type Phase = "splash" | "welcome" | "viewer";

export default function App() {
  const [phase, setPhase] = useState<Phase>("splash");
  const [splashFading, setSplashFading] = useState(false);
  const [splashMounted, setSplashMounted] = useState(true);
  const [recents, setRecents] = useState<RecentItem[]>(() => (IS_TAURI ? loadRecents() : []));
  const [doc, setDoc] = useState<DocHandle | null>(null);
  const [passwordAsk, setPasswordAsk] = useState<{ wrong: boolean } | null>(null);
  const passwordResolve = useRef<((value: string | null) => void) | null>(null);
  const [passwordValue, setPasswordValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recentsRef = useRef(recents);
  recentsRef.current = recents;

  useEffect(() => {
    const t1 = window.setTimeout(() => setSplashFading(true), 650);
    const t2 = window.setTimeout(() => {
      setPhase("welcome");
      setSplashMounted(false);
    }, 980);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, []);

  useEffect(() => {
    document.title = phase === "viewer" && doc ? `${doc.name} — Voluma` : "Voluma";
  }, [phase, doc]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2800);
  }, []);

  const updateRecents = useCallback((fn: (prev: RecentItem[]) => RecentItem[]) => {
    setRecents((prev) => {
      const next = fn(prev);
      if (IS_TAURI) persistRecents(next);
      return next;
    });
  }, []);

  const clearRecents = useCallback(() => {
    if (IS_TAURI) persistRecents([]);
    setRecents([]);
    showToast("已清空最近文件记录，磁盘上的 PDF 没有动");
  }, [showToast]);

  const removeRecent = useCallback((target: string) => {
    updateRecents((prev) => prev.filter((item) => item.path !== target));
    showToast("已从最近记录移除，磁盘上的 PDF 没有动");
  }, [showToast, updateRecents]);

  const askPassword = useCallback((wrong: boolean) => new Promise<string | null>((resolve) => {
    passwordResolve.current = resolve;
    setPasswordValue("");
    setPasswordAsk({ wrong });
  }), []);

  const settlePassword = useCallback((value: string | null) => {
    const resolve = passwordResolve.current;
    passwordResolve.current = null;
    setPasswordAsk(null);
    resolve?.(value);
  }, []);

  const isPasswordError = (error: unknown): boolean => {
    const item = error as { name?: string; code?: number; message?: string } | null;
    return item?.name === "PasswordException" || item?.code === 1 || item?.code === 2 || /password/i.test(item?.message ?? "");
  };

  const openByPath = useCallback(
    async (path: string, seed?: RecentItem) => {
      setBusy(true);
      try {
        const data = await readDocument(path);
        let password: string | undefined;
        let opened = false;
        while (!opened) {
          try {
            const probe = await openPdf(data.slice(0), password);
            probe.destroy();
            opened = true;
          } catch (error) {
            if (!isPasswordError(error)) throw error;
            const answer = await askPassword(Boolean(password));
            if (answer === null) throw new Error("已取消输入打开密码");
            password = answer;
          }
        }
        setDoc({
          path,
          name: baseName(path),
          data,
          startPage: seed?.lastPage ?? 1,
          startZoom: seed?.zoom ?? "fit",
          password,
        });
        setPhase("viewer");
      } catch (e) {
        showToast(`打不开这个文件：${String(e)}`);
        updateRecents((prev) => prev.filter((r) => r.path !== path));
      } finally {
        setBusy(false);
      }
    },
    [askPassword, showToast, updateRecents]
  );

  const openPicker = useCallback(async () => {
    if (IS_TAURI) {
      try {
        const path = await pickPdf();
        if (path) await openByPath(path);
      } catch (e) {
        showToast(`打开对话框出错：${String(e)}`);
      }
    } else {
      fileInputRef.current?.click();
    }
  }, [openByPath, showToast]);

  const onBrowserFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const data = await file.arrayBuffer();
      setDoc({
        path: `browser:${file.name}`,
        name: baseName(file.name),
        data,
        startPage: 1,
        startZoom: "fit",
      });
      setPhase("viewer");
    } catch (err) {
      showToast(`读取文件失败：${String(err)}`);
    }
  };

  const onMeta = useCallback(
    (pages: number, cover: string) => {
      const d = doc;
      if (!d || !IS_TAURI) return;
      updateRecents((prev) => {
        const existing = prev.find((r) => r.path === d.path);
        if (existing) {
          return patchRecent(prev, d.path, { pages, cover: cover || existing.cover, size: d.data.byteLength });
        }
        return upsertRecent(prev, {
          path: d.path,
          name: d.name,
          size: d.data.byteLength,
          pages,
          lastPage: d.startPage,
          zoom: d.startZoom,
          cover: cover || undefined,
          updatedAt: Date.now(),
        });
      });
    },
    [doc, updateRecents]
  );

  const onProgress = useCallback(
    (page: number, zoom: number | "fit", pages: number) => {
      if (!doc || !IS_TAURI || doc.path.startsWith("browser:")) return;
      setRecents((prev) => {
        const target = prev.find((r) => r.path === doc.path);
        if (!target || (target.lastPage === page && target.zoom === zoom && target.pages === pages)) {
          return prev;
        }
        const next = patchRecent(prev, doc.path, { lastPage: page, zoom, pages });
        persistRecents(next);
        return next;
      });
    },
    [doc]
  );

  const closeDoc = useCallback(() => {
    setDoc(null);
    setPhase("welcome");
  }, []);

  const reloadDoc = useCallback(async () => {
    if (!doc) return;
    try {
      const data = await readDocument(doc.path);
      setDoc((prev) => (prev ? { ...prev, data } : prev));
    } catch (e) {
      showToast(`重新读取文件失败：${String(e)}`);
      throw e;
    }
  }, [doc, showToast]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "o") {
        e.preventDefault();
        if (!busy) openPicker();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openPicker, busy]);

  useEffect(() => {
    (window as unknown as { __voluma?: unknown }).__voluma = {
      version: "1.14.0",
      open: (path: string) => openByPath(path),
      close: () => setPhase("welcome"),
      state: () => ({ phase, doc: doc ? { path: doc.path, name: doc.name, hasPassword: !!doc.password } : null }),
    };
    return () => {
      const target = window as unknown as { __voluma?: unknown };
      if (target.__voluma) delete target.__voluma;
    };
  }, [doc, openByPath, phase]);

  return (
    <>
      {splashMounted && <Splash fading={splashFading} />}

      {phase === "welcome" && (
        <Welcome
          recents={recents}
          onOpenPicker={openPicker}
          onOpenRecent={(item) => openByPath(item.path, item)}
          onClearRecents={clearRecents}
          onRemoveRecent={removeRecent}
          busy={busy}
        />
      )}

      {phase === "viewer" && doc && (
        <Viewer
          key={doc.path}
          doc={doc}
          onClose={closeDoc}
          onProgress={onProgress}
          onMeta={onMeta}
          onNotice={showToast}
          onOpenAnother={openPicker}
          onReload={reloadDoc}
        />
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf"
        hidden
        onChange={onBrowserFile}
      />

      {passwordAsk && (
        <div className="password-mask" role="dialog" aria-modal="true" aria-label="需要打开密码">
          <form
            className="password-card"
            onSubmit={(event) => { event.preventDefault(); settlePassword(passwordValue); }}
          >
            <h3>{passwordAsk.wrong ? "密码不正确" : "这份 PDF 已加密"}</h3>
            <p>{passwordAsk.wrong ? "再试一次；密码区分大小写。" : "输入打开密码后继续，密码只在本机内存中使用，不会保存到磁盘。"}</p>
            <input
              autoFocus
              type="password"
              value={passwordValue}
              placeholder="PDF 打开密码"
              onChange={(event) => setPasswordValue(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Escape") settlePassword(null); }}
            />
            <div className="password-actions">
              <button type="button" onClick={() => settlePassword(null)}>取消</button>
              <button type="submit" disabled={!passwordValue}>打开</button>
            </div>
          </form>
        </div>
      )}

      {toast && <div className="toast">{toast}</div>}
    </>
  );
}
