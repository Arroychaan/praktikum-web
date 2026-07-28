import React, { useState, useEffect, useRef } from 'react';

// Define local storage keys
const LOCAL_STORAGE_KEYS = {
  TASKS: 'baja_tasks_v1',
  STRIKES: 'baja_strikes_v1',
  LOCKOUT: 'baja_lockout_v1',
  REDEMPTION_ACTIVE: 'baja_redemption_active_v1',
  REDEMPTION_SECONDS: 'baja_redemption_seconds_v1',
  DIET: 'baja_diet_v1',
  LAST_SAVED_DATE: 'baja_last_saved_date_v1',
  TUTORIAL_SEEN: 'baja_tutorial_seen_v1',
  REDEMPTION_STARTED_AT: 'baja_redemption_started_at_v1',
  HISTORY: 'baja_history_v1',
};

interface Task {
  id: string;
  name: string;
  durationMinutes: number;
  remainingSeconds: number;
  status: 'pending' | 'active' | 'completed' | 'failed';
  startedAt?: number;
}

interface DietState {
  makanBersih: 'YA' | 'TIDAK' | null;
  air2L: 'YA' | 'TIDAK' | null;
  proteinTercapai: 'YA' | 'TIDAK' | null;
}

interface HistoryItem {
  id: string;
  timestamp: number;
  type: 'task_completed' | 'task_failed' | 'diet_success' | 'diet_failed' | 'lockout' | 'redemption';
  detail: string;
}

// --- AUDIO SYNTHESIZER (Web Audio API) ---
const playSound = (type: 'success' | 'failure' | 'click' | 'lockout') => {
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    if (ctx.state === 'suspended') {
      ctx.resume();
    }

    if (type === 'click') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(800, ctx.currentTime);
      gain.gain.setValueAtTime(0.05, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.05);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.05);
    } else if (type === 'success') {
      const now = ctx.currentTime;
      const playNote = (freq: number, start: number, duration: number) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.1, start);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + duration);
      };
      playNote(523.25, now, 0.1); // C5
      playNote(659.25, now + 0.08, 0.1); // E5
      playNote(783.99, now + 0.16, 0.15); // G5
      playNote(1046.50, now + 0.24, 0.3); // C6
    } else if (type === 'failure') {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(150, now);
      osc.frequency.linearRampToValueAtTime(80, now + 0.4);
      gain.gain.setValueAtTime(0.15, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.4);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(now + 0.4);
    } else if (type === 'lockout') {
      const now = ctx.currentTime;
      const duration = 1.5;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(220, now);
      for (let i = 0; i < duration * 4; i++) {
        const t = now + (i * 0.25);
        osc.frequency.linearRampToValueAtTime(i % 2 === 0 ? 440 : 220, t);
      }
      gain.gain.setValueAtTime(0.15, now);
      gain.gain.linearRampToValueAtTime(0.15, now + duration - 0.2);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(now + duration);
    }
  } catch (e) {
    console.error("Audio Context failed to play sound", e);
  }
};

// --- BROWSER NOTIFICATIONS ---
const requestNotificationPermission = () => {
  if ('Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission().then((permission) => {
      if (permission === 'granted') {
        sendNotification("BAJA | NOTIFIKASI AKTIF", "Sistem pemantau disiplin siap mengirimkan peringatan.");
      }
    });
  }
};

const sendNotification = (title: string, body: string) => {
  if ('Notification' in window && Notification.permission === 'granted') {
    new Notification(title, {
      body,
    });
  }
};

export default function App() {
  // --- STATE INITIALIZATION & LOCAL STORAGE ---

  const [showTutorial, setShowTutorial] = useState<boolean>(() => {
    return localStorage.getItem(LOCAL_STORAGE_KEYS.TUTORIAL_SEEN) !== 'true';
  });

  const [tutorialStep, setTutorialStep] = useState<number>(1);

  const [tasks, setTasks] = useState<Task[]>(() => {
    const saved = localStorage.getItem(LOCAL_STORAGE_KEYS.TASKS);
    return saved ? JSON.parse(saved) : [];
  });

  const [strikes, setStrikes] = useState<number>(() => {
    const saved = localStorage.getItem(LOCAL_STORAGE_KEYS.STRIKES);
    return saved ? parseInt(saved, 10) : 0;
  });

  const [lockout, setLockout] = useState<boolean>(() => {
    const saved = localStorage.getItem(LOCAL_STORAGE_KEYS.LOCKOUT);
    return saved === 'true';
  });

  const [redemptionActive, setRedemptionActive] = useState<boolean>(() => {
    const saved = localStorage.getItem(LOCAL_STORAGE_KEYS.REDEMPTION_ACTIVE);
    return saved === 'true';
  });

  const [redemptionSeconds, setRedemptionSeconds] = useState<number>(() => {
    const startedAtStr = localStorage.getItem(LOCAL_STORAGE_KEYS.REDEMPTION_STARTED_AT);
    if (startedAtStr) {
      const startedAt = parseInt(startedAtStr, 10);
      const elapsed = Math.floor((Date.now() - startedAt) / 1000);
      return Math.max(0, 30 * 60 - elapsed);
    }
    const saved = localStorage.getItem(LOCAL_STORAGE_KEYS.REDEMPTION_SECONDS);
    return saved ? parseInt(saved, 10) : 30 * 60; // 30 minutes
  });

  const [diet, setDiet] = useState<DietState>(() => {
    const todayStr = new Date().toISOString().split('T')[0];
    const savedDate = localStorage.getItem(LOCAL_STORAGE_KEYS.LAST_SAVED_DATE);
    const savedDiet = localStorage.getItem(LOCAL_STORAGE_KEYS.DIET);

    if (savedDate === todayStr && savedDiet) {
      return JSON.parse(savedDiet);
    } else {
      const freshDiet: DietState = { makanBersih: null, air2L: null, proteinTercapai: null };
      localStorage.setItem(LOCAL_STORAGE_KEYS.LAST_SAVED_DATE, todayStr);
      localStorage.setItem(LOCAL_STORAGE_KEYS.DIET, JSON.stringify(freshDiet));
      return freshDiet;
    }
  });

  // State to trigger brief red flash/pulse on strikes
  const [pulseActive, setPulseActive] = useState<boolean>(false);

  // Time display
  const [currentTime, setCurrentTime] = useState<string>('');
  const [currentDate, setCurrentDate] = useState<string>('');

  // Form input state
  const [taskName, setTaskName] = useState<string>('');
  const [taskDuration, setTaskDuration] = useState<string>('');

  // Browser Notification low time sent tracker
  const [hasNotifiedLowTime, setHasNotifiedLowTime] = useState<boolean>(false);

  // History Log State
  const [history, setHistory] = useState<HistoryItem[]>(() => {
    const saved = localStorage.getItem(LOCAL_STORAGE_KEYS.HISTORY);
    return saved ? JSON.parse(saved) : [];
  });

  // Developer mode easter egg states
  const [devMode, setDevMode] = useState<boolean>(false);
  const [devClicks, setDevClicks] = useState<number>(0);

  // Sync state to local storage when changed
  useEffect(() => {
    localStorage.setItem(LOCAL_STORAGE_KEYS.TASKS, JSON.stringify(tasks));
  }, [tasks]);

  useEffect(() => {
    localStorage.setItem(LOCAL_STORAGE_KEYS.STRIKES, strikes.toString());
  }, [strikes]);

  useEffect(() => {
    localStorage.setItem(LOCAL_STORAGE_KEYS.LOCKOUT, lockout.toString());
  }, [lockout]);

  useEffect(() => {
    localStorage.setItem(LOCAL_STORAGE_KEYS.REDEMPTION_ACTIVE, redemptionActive.toString());
  }, [redemptionActive]);

  useEffect(() => {
    localStorage.setItem(LOCAL_STORAGE_KEYS.REDEMPTION_SECONDS, redemptionSeconds.toString());
  }, [redemptionSeconds]);

  useEffect(() => {
    localStorage.setItem(LOCAL_STORAGE_KEYS.HISTORY, JSON.stringify(history));
  }, [history]);

  // System diagnostic clock
  useEffect(() => {
    const updateClock = () => {
      const d = new Date();
      const nowTime = d.toTimeString().split(' ')[0];
      const nowDate = d.toISOString().split('T')[0];
      
      setCurrentTime(nowTime);
      setCurrentDate((prevDate) => {
        // Rollover check: reset diet targets if system day rolls over
        if (prevDate && prevDate !== nowDate) {
          setDiet({ makanBersih: null, air2L: null, proteinTercapai: null });
          localStorage.setItem(LOCAL_STORAGE_KEYS.LAST_SAVED_DATE, nowDate);
          localStorage.setItem(LOCAL_STORAGE_KEYS.DIET, JSON.stringify({ makanBersih: null, air2L: null, proteinTercapai: null }));
        }
        return nowDate;
      });
    };
    updateClock();
    const interval = setInterval(updateClock, 1000);
    return () => clearInterval(interval);
  }, []);

  // History Helper
  const addToHistory = (item: Omit<HistoryItem, 'id'>) => {
    const newItem: HistoryItem = {
      ...item,
      id: Date.now().toString() + Math.random().toString(36).substring(2, 5)
    };
    setHistory((prev) => {
      const updated = [newItem, ...prev];
      return updated.slice(0, 50); // Keep last 50 logs
    });
  };

  const activeTask = tasks.find((t) => t.status === 'active');
  const upcomingTasks = tasks.filter((t) => t.status === 'pending');
  const activeTaskId = activeTask?.id;

  // Reset notifications flag when active task changes
  useEffect(() => {
    setHasNotifiedLowTime(false);
  }, [activeTaskId]);

  // Reference to always access latest state in the interval timer
  const stateRef = useRef({ tasks, lockout, redemptionActive, hasNotifiedLowTime, strikes });
  useEffect(() => {
    stateRef.current = { tasks, lockout, redemptionActive, hasNotifiedLowTime, strikes };
  });

  // --- COUNTDOWN TIMER INTERVAL (TIME-SYNC / ANTI-DRIFT) ---
  useEffect(() => {
    const syncTimers = () => {
      const { tasks: currentTasks, lockout: currentLockout, redemptionActive: currentRedemptionActive, hasNotifiedLowTime: currentHasNotified } = stateRef.current;
      
      if (currentLockout) {
        if (currentRedemptionActive) {
          const startedAtStr = localStorage.getItem(LOCAL_STORAGE_KEYS.REDEMPTION_STARTED_AT);
          if (startedAtStr) {
            const startedAt = parseInt(startedAtStr, 10);
            const elapsed = Math.floor((Date.now() - startedAt) / 1000);
            const remaining = Math.max(0, 30 * 60 - elapsed);
            setRedemptionSeconds(remaining);
            localStorage.setItem(LOCAL_STORAGE_KEYS.REDEMPTION_SECONDS, remaining.toString());
          }
        }
      } else {
        const active = currentTasks.find((t) => t.status === 'active');
        if (!active) return;

        const startedAt = active.startedAt || Date.now();
        const elapsedSeconds = Math.floor((Date.now() - startedAt) / 1000);
        const totalSeconds = active.durationMinutes * 60;
        const remaining = Math.max(0, totalSeconds - elapsedSeconds);

        if (remaining <= 0) {
          // 1. Update tasks state (purely)
          setTasks((prevTasks) => 
            prevTasks.map((t) =>
              t.status === 'active' ? { ...t, remainingSeconds: 0, status: 'failed' as const, startedAt } : t
            )
          );

          // 2. Perform all side effects (safely outside state updater)
          setStrikes((prevStrikes) => {
            const nextStrikes = prevStrikes + 1;
            localStorage.setItem(LOCAL_STORAGE_KEYS.STRIKES, nextStrikes.toString());
            return nextStrikes;
          });
          setLockout(true);
          localStorage.setItem(LOCAL_STORAGE_KEYS.LOCKOUT, 'true');
          triggerWarningPulse();
          playSound('lockout');
          
          addToHistory({
            type: 'task_failed',
            detail: `${active.name} (WAKTU HABIS)`,
            timestamp: Date.now()
          });
          addToHistory({
            type: 'lockout',
            detail: 'SISTEM DIKUNCI (TUGAS KADALUARSA)',
            timestamp: Date.now()
          });
          
          sendNotification("BAJA | SISTEM TERKUNCI", `Tugas "${active.name}" kehabisan waktu. Sistem dikunci!`);
        } else {
          // Check for low time warning (60s)
          if (remaining <= 60 && !currentHasNotified) {
            setHasNotifiedLowTime(true);
            sendNotification("BAJA | TUGAS SEGERA BERAKHIR", `Tugas "${active.name}" tersisa kurang dari 1 menit!`);
          }

          // Only update state if remainingSeconds or startedAt changed to prevent infinite loops
          if (active.remainingSeconds !== remaining || active.startedAt !== startedAt) {
            setTasks((prevTasks) =>
              prevTasks.map((t) =>
                t.status === 'active' ? { ...t, remainingSeconds: remaining, startedAt } : t
              )
            );
          }
        }
      }
    };

    syncTimers(); // Run once immediately
    const interval = setInterval(syncTimers, 1000);
    return () => clearInterval(interval);
  }, []);

  // --- ACTIONS ---

  const triggerWarningPulse = () => {
    setPulseActive(true);
    setTimeout(() => setPulseActive(false), 800);
  };

  const handleTitleClick = () => {
    const next = devClicks + 1;
    if (next >= 5) {
      setDevMode((curr) => !curr);
      playSound('click');
      setDevClicks(0);
    } else {
      setDevClicks(next);
    }
  };

  const handleAddTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (lockout) return;

    const nameStr = taskName.trim();
    const durationNum = parseInt(taskDuration, 10);

    if (!nameStr || isNaN(durationNum) || durationNum <= 0) {
      alert("Input tidak valid.");
      return;
    }

    playSound('click');
    const newId = Date.now().toString();
    const durationSeconds = durationNum * 60;

    setTasks((prev) => {
      const hasActive = prev.some((t) => t.status === 'active');
      const newTask: Task = {
        id: newId,
        name: nameStr.toUpperCase(),
        durationMinutes: durationNum,
        remainingSeconds: durationSeconds,
        status: hasActive ? 'pending' : 'active',
        startedAt: hasActive ? undefined : Date.now(),
      };
      return [...prev, newTask];
    });

    setTaskName('');
    setTaskDuration('');
  };

  const handleDeleteTask = (id: string) => {
    playSound('click');
    setTasks((prev) => prev.filter((t) => t.id !== id));
  };

  const handleCompleteActiveTask = () => {
    if (!activeTask) return;
    playSound('success');

    addToHistory({
      type: 'task_completed',
      detail: activeTask.name,
      timestamp: Date.now()
    });

    setTasks((prev) => {
      const activeIdx = prev.findIndex((t) => t.status === 'active');
      if (activeIdx === -1) return prev;

      let updated = prev.map((t, idx) =>
        idx === activeIdx ? { ...t, status: 'completed' as const } : t
      );

      const nextPendingIdx = updated.findIndex((t) => t.status === 'pending');
      if (nextPendingIdx !== -1) {
        updated = updated.map((t, idx) =>
          idx === nextPendingIdx ? { ...t, status: 'active' as const, startedAt: Date.now() } : t
        );
      }

      return updated;
    });
  };

  const handleSkipActiveTask = () => {
    if (!activeTask) return;
    playSound('failure');

    addToHistory({
      type: 'task_failed',
      detail: `${activeTask.name} (DILEWATI)`,
      timestamp: Date.now()
    });

    // 1. Update tasks state (purely)
    setTasks((prev) => {
      const activeIdx = prev.findIndex((t) => t.status === 'active');
      if (activeIdx === -1) return prev;

      let updated = prev.map((t, idx) =>
        idx === activeIdx ? { ...t, status: 'failed' as const } : t
      );

      const nextPendingIdx = updated.findIndex((t) => t.status === 'pending');
      if (nextPendingIdx !== -1) {
        updated = updated.map((t, idx) =>
          idx === nextPendingIdx ? { ...t, status: 'active' as const, startedAt: Date.now() } : t
        );
      }

      return updated;
    });

    // 2. Perform side effects (outside state updater!)
    setStrikes((prevStrikes) => {
      const nextStrikes = prevStrikes + 1;
      localStorage.setItem(LOCAL_STORAGE_KEYS.STRIKES, nextStrikes.toString());
      if (nextStrikes >= 3) {
        setLockout(true);
        localStorage.setItem(LOCAL_STORAGE_KEYS.LOCKOUT, 'true');
        addToHistory({
          type: 'lockout',
          detail: 'SISTEM DIKUNCI (3 PELANGGARAN)',
          timestamp: Date.now()
        });
        sendNotification("BAJA | SISTEM TERKUNCI", "Terlalu banyak pelanggaran. Sistem dikunci!");
      }
      return nextStrikes;
    });
    triggerWarningPulse();
  };

  const handleDietCheck = (key: keyof DietState, val: 'YA' | 'TIDAK') => {
    if (diet[key] !== null) return;

    playSound('click');
    setDiet((prev) => {
      const updated = { ...prev, [key]: val };
      localStorage.setItem(LOCAL_STORAGE_KEYS.DIET, JSON.stringify(updated));
      return updated;
    });

    addToHistory({
      type: val === 'YA' ? 'diet_success' : 'diet_failed',
      detail: `DIET - ${key === 'makanBersih' ? 'MAKAN BERSIH' : key === 'air2L' ? 'MINUM 2L' : 'TARGET PROTEIN'}: ${val}`,
      timestamp: Date.now()
    });

    if (val === 'TIDAK') {
      playSound('failure');
      setStrikes((prevStrikes) => {
        const nextStrikes = prevStrikes + 1;
        localStorage.setItem(LOCAL_STORAGE_KEYS.STRIKES, nextStrikes.toString());
        if (nextStrikes >= 3) {
          setLockout(true);
          localStorage.setItem(LOCAL_STORAGE_KEYS.LOCKOUT, 'true');
          addToHistory({
            type: 'lockout',
            detail: 'SISTEM DIKUNCI (PELANGGARAN DIET)',
            timestamp: Date.now()
          });
          sendNotification("BAJA | SISTEM TERKUNCI", "Pelanggaran diet mendeteksi kemalasan. Sistem dikunci!");
        }
        return nextStrikes;
      });
      triggerWarningPulse();
    }
  };

  const handleStartRedemption = () => {
    playSound('click');
    setRedemptionActive(true);
    setRedemptionSeconds(30 * 60);
    const now = Date.now();
    localStorage.setItem(LOCAL_STORAGE_KEYS.REDEMPTION_ACTIVE, 'true');
    localStorage.setItem(LOCAL_STORAGE_KEYS.REDEMPTION_SECONDS, (30 * 60).toString());
    localStorage.setItem(LOCAL_STORAGE_KEYS.REDEMPTION_STARTED_AT, now.toString());

    addToHistory({
      type: 'redemption',
      detail: 'HUKUMAN DIRETAS / PENEBUSAN DIMULAI',
      timestamp: now
    });
  };

  const handleCompleteRedemption = () => {
    playSound('success');
    setStrikes(0);
    setLockout(false);
    setRedemptionActive(false);
    setRedemptionSeconds(30 * 60);

    localStorage.setItem(LOCAL_STORAGE_KEYS.STRIKES, '0');
    localStorage.setItem(LOCAL_STORAGE_KEYS.LOCKOUT, 'false');
    localStorage.setItem(LOCAL_STORAGE_KEYS.REDEMPTION_ACTIVE, 'false');
    localStorage.setItem(LOCAL_STORAGE_KEYS.REDEMPTION_SECONDS, (30 * 60).toString());
    localStorage.removeItem(LOCAL_STORAGE_KEYS.REDEMPTION_STARTED_AT);

    setTasks((prev) => {
      return prev.map((t) => (t.status === 'active' ? { ...t, status: 'failed' as const } : t));
    });

    addToHistory({
      type: 'redemption',
      detail: 'PENEBUSAN SELESAI (SISTEM DIPULIHKAN)',
      timestamp: Date.now()
    });
  };

  // Helper formatting function for timer (HH:MM:SS)
  const formatTime = (totalSeconds: number): string => {
    if (totalSeconds < 0) return '00:00:00';
    const hrs = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;
    return [
      hrs.toString().padStart(2, '0'),
      mins.toString().padStart(2, '0'),
      secs.toString().padStart(2, '0'),
    ].join(':');
  };


  // --- DEVELOPER OVERRIDES ---
  const devFastForwardRedemption = () => {
    playSound('click');
    const fakeStartedAt = Date.now() - (30 * 60 - 10) * 1000;
    setRedemptionSeconds(10);
    localStorage.setItem(LOCAL_STORAGE_KEYS.REDEMPTION_SECONDS, '10');
    localStorage.setItem(LOCAL_STORAGE_KEYS.REDEMPTION_STARTED_AT, fakeStartedAt.toString());
  };

  const devForceSystemRestore = () => {
    playSound('success');
    handleCompleteRedemption();
  };

  const devTriggerLockout = () => {
    playSound('lockout');
    setStrikes(3);
    localStorage.setItem(LOCAL_STORAGE_KEYS.STRIKES, '3');
    setLockout(true);
    localStorage.setItem(LOCAL_STORAGE_KEYS.LOCKOUT, 'true');

    addToHistory({
      type: 'lockout',
      detail: 'SISTEM DIKUNCI (PASTA PENGEMBANG)',
      timestamp: Date.now()
    });
  };

  const devClearAllTasks = () => {
    playSound('click');
    setTasks([]);
    localStorage.removeItem(LOCAL_STORAGE_KEYS.TASKS);
  };

  // --- TUTORIAL / ONBOARDING SCREEN ---
  if (showTutorial) {
    const dismissTutorial = () => {
      playSound('click');
      localStorage.setItem(LOCAL_STORAGE_KEYS.TUTORIAL_SEEN, 'true');
      setShowTutorial(false);
      requestNotificationPermission();
    };

    const nextStep = () => {
      playSound('click');
      setTutorialStep(prev => prev + 1);
    };
    const prevStep = () => {
      playSound('click');
      setTutorialStep(prev => prev - 1);
    };

    return (
      <div className="min-h-screen bg-neutral-950 text-white font-mono flex flex-col justify-center items-center p-4 md:p-12 select-none border-4 md:border-8 border-white">
        <div className="w-[95vw] lg:w-[50vw] border-2 md:border-4 border-white p-6 md:p-12 bg-black shadow-[8px_8px_0_0_#fff] md:shadow-[12px_12px_0_0_#fff] flex flex-col">

          <div className="flex justify-between items-end border-b-2 md:border-b-4 border-white pb-4 md:pb-6 mb-6 md:mb-8">
            <h1 className="text-2xl sm:text-3xl md:text-5xl font-black tracking-tighter uppercase">
              PANDUAN SISTEM BAJA
            </h1>
            <div className="text-xl font-bold bg-white text-black px-3 py-1">
              {tutorialStep} / 4
            </div>
          </div>

          <div className="min-h-[250px] md:min-h-[300px] flex flex-col justify-center text-xs sm:text-sm md:text-lg text-neutral-300 font-bold leading-relaxed mb-8 md:mb-10">

            {tutorialStep === 1 && (
              <div className="space-y-4 md:space-y-6 animate-fade-in">
                <p className="text-white bg-red-600 px-3 py-1 md:px-4 md:py-2 inline-block uppercase tracking-wider text-base md:text-xl">
                  PERINGATAN: INI BUKAN APLIKASI MOTIVASI.
                </p>
                <p className="text-base sm:text-lg md:text-xl leading-relaxed">
                  Selamat datang di Baja. Ini adalah sistem pengawas disiplin tanpa ampun.
                  Tidak ada kata-kata manis. Tidak ada stiker penghargaan.
                </p>
                <p className="text-base sm:text-lg md:text-xl leading-relaxed">
                  Aplikasi ini dirancang dengan satu tujuan: <span className="text-white border-b-2 border-red-600">Memaksa Anda menyelesaikan tugas Anda tanpa alasan.</span>
                </p>
              </div>
            )}

            {tutorialStep === 2 && (
              <div className="space-y-4 md:space-y-6 animate-fade-in">
                <h2 className="text-2xl md:text-3xl font-black text-white uppercase mb-2 md:mb-4">1. MANAJEMEN TUGAS</h2>
                <p>
                  Anda wajib memasukkan nama tugas dan target waktunya (dalam menit).
                </p>
                <div className="border-l-2 md:border-l-4 border-white pl-4 md:pl-6 py-2 space-y-3 md:space-y-4 text-xs sm:text-sm">
                  <p>► Segera setelah tugas ditambahkan, <span className="text-white">waktu akan langsung berjalan mundur.</span></p>
                  <p>► Selesaikan sebelum waktu habis. Jika waktu habis, atau Anda menekan tombol "LEWATI", Anda mendapat <span className="text-red-500 bg-red-950 px-2 font-mono">1 PELANGGARAN</span>.</p>
                  <p>► <span className="text-white border-b border-white">Baru:</span> Anda bisa menghapus tugas antrean menggunakan tombol <span className="text-white font-mono">[X]</span>.</p>
                  <p>► <span className="text-white border-b border-white">Waktu Sinkron:</span> Timer berjalan akurat dengan sistem waktu riil meskipun tab ditutup atau komputer mati.</p>
                </div>
              </div>
            )}

            {tutorialStep === 3 && (
              <div className="space-y-4 md:space-y-6 animate-fade-in">
                <h2 className="text-2xl md:text-3xl font-black text-white uppercase mb-2 md:mb-4">2. CEK DIET & RIWAYAT</h2>
                <p>
                  Setiap hari, sistem akan menanyakan komitmen diet Anda melalui pertanyaan YA/TIDAK.
                </p>
                <div className="border-l-2 md:border-l-4 border-white pl-4 md:pl-6 py-2 space-y-3 md:space-y-4 text-xs sm:text-sm">
                  <p>► Jawablah dengan sangat jujur.</p>
                  <p>► Jika Anda melanggar komitmen dan menjawab "TIDAK", Anda langsung mendapatkan <span className="text-red-500 bg-red-950 px-2 font-mono">1 PELANGGARAN</span>.</p>
                  <p>► <span className="text-white border-b border-white">Log Diagnosis:</span> Semua keberhasilan, kegagalan, dan riwayat diet harian Anda kini tercatat di panel diagnosis di bagian bawah.</p>
                </div>
              </div>
            )}

            {tutorialStep === 4 && (
              <div className="space-y-4 md:space-y-6 animate-fade-in">
                <h2 className="text-2xl md:text-3xl font-black text-red-500 uppercase mb-2 md:mb-4">3. HUKUMAN & NOTIFIKASI</h2>
                <p>
                  Akumulasi total <span className="text-white font-mono">3 PELANGGARAN</span> atau tugas aktif yang kadaluarsa akan mengunci seluruh sistem secara total.
                </p>
                <div className="bg-neutral-900 border-2 border-red-600 p-4 md:p-6 space-y-3 md:space-y-4 text-xs sm:text-sm">
                  <p>► <span className="text-red-500 font-bold">CARA MEMBUKA KUNCI:</span> Anda wajib mengaktifkan mode penebusan fisik selama 30 menit riil (tidak bisa dilewati dengan menutup browser).</p>
                  <p>► <span className="text-emerald-500 font-bold">NOTIFIKASI & AUDIO:</span> Sistem akan berbunyi chiptune dan mengirimkan notifikasi browser 1 menit sebelum tugas berakhir.</p>
                </div>
              </div>
            )}

          </div>

          <div className="flex flex-col sm:flex-row gap-3 md:gap-4 mt-auto">
            {tutorialStep > 1 && (
              <button
                onClick={prevStep}
                className="w-full sm:w-1/3 bg-transparent text-white hover:bg-neutral-800 transition-all border-2 md:border-4 border-white font-black text-sm md:text-lg py-3 md:py-4 cursor-pointer uppercase tracking-widest"
              >
                [ KEMBALI ]
              </button>
            )}

            {tutorialStep < 4 ? (
              <button
                onClick={nextStep}
                className="w-full flex-1 bg-white text-black hover:bg-neutral-200 active:translate-y-1 transition-all border-2 md:border-4 border-black font-black text-sm md:text-lg py-3 md:py-4 shadow-[4px_4px_0_0_#808080] md:shadow-[6px_6px_0_0_#808080] hover:shadow-none cursor-pointer uppercase tracking-widest"
              >
                [ SELANJUTNYA ]
              </button>
            ) : (
              <button
                onClick={dismissTutorial}
                className="w-full flex-1 bg-red-600 text-white hover:bg-red-700 active:translate-y-1 transition-all border-2 md:border-4 border-white font-black text-xs sm:text-sm md:text-lg py-3 md:py-4 shadow-[4px_4px_0_0_#fff] md:shadow-[6px_6px_0_0_#fff] hover:shadow-none cursor-pointer uppercase tracking-widest"
              >
                [ SAYA MENGERTI & SIAP MULAI ]
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // --- LOCKOUT STATE RENDER ---
  if (lockout) {
    return (
      <div className="min-h-screen bg-red-600 text-white font-mono flex flex-col justify-between p-6 md:p-12 border-8 border-white animate-lockout-pulse select-none">
        <header className="flex justify-between items-center border-b-4 border-white pb-6">
          <div
            onClick={handleTitleClick}
            className="text-xl md:text-2xl font-black uppercase tracking-tighter cursor-pointer select-none hover:text-white transition-colors"
            title="Klik 5x untuk Mode Pengembang"
          >
            BAJA | TERKUNCI {devMode && <span className="text-white text-xs font-mono ml-2 border border-white px-1 py-0.5">[DEV]</span>}
          </div>
          <div className="bg-black text-red-600 font-bold px-4 py-2 border-2 border-white animate-text-strobe">
            PELANGGARAN: [ {strikes} / 3 ]
          </div>
        </header>

        <main className="max-w-2xl w-full mx-auto my-auto border-4 border-white p-6 md:p-10 bg-black shadow-[8px_8px_0_0_#fff]">
          <h1 className="text-3xl md:text-5xl font-black tracking-tight text-center text-red-600 uppercase mb-4">
            APLIKASI TERKUNCI
          </h1>
          <p className="text-center text-sm md:text-base border-b border-neutral-800 pb-6 mb-8 text-neutral-400">
            PERINGATAN: KEMALASAN TERDETEKSI. APLIKASI DIKUNCI SEMENTARA.
          </p>

          {!redemptionActive ? (
            <div className="space-y-6 text-center">
              <p className="text-sm leading-relaxed">
                UNTUK MEMBUKA KUNCI, ANDA HARUS MELAKUKAN OLAHRAGA FISIK BERAT SELAMA 30 MENIT.
              </p>
              <button
                onClick={handleStartRedemption}
                className="w-full bg-red-600 text-white hover:bg-red-700 active:translate-y-1 transition-all border-4 border-white font-black text-lg py-4 shadow-[4px_4px_0_0_#fff] hover:shadow-none cursor-pointer"
              >
                [ MULAI HUKUMAN (30 MENIT) ]
              </button>
            </div>
          ) : (
            <div className="space-y-8 text-center">
              <div className="text-6xl md:text-8xl font-black font-mono tracking-widest text-red-600 select-all">
                {formatTime(redemptionSeconds)}
              </div>
              <p className="text-sm font-bold text-red-500 animate-pulse uppercase">
                HUKUMAN SEDANG BERJALAN. LAKUKAN SEKARANG.
              </p>
              {redemptionSeconds === 0 && (
                <button
                  onClick={handleCompleteRedemption}
                  className="w-full bg-white text-black hover:bg-neutral-200 active:translate-y-1 transition-all border-4 border-black font-black text-lg py-4 shadow-[4px_4px_0_0_#dc2626] hover:shadow-none cursor-pointer"
                >
                  [ BUKA KUNCI APLIKASI ]
                </button>
              )}
            </div>
          )}
        </main>

        <footer className="border-t-4 border-white pt-6 flex flex-col md:flex-row justify-between items-center gap-4 text-xs">
          <div className="font-bold">STATUS: TERKUNCI</div>
          {devMode && (
            <div className="flex flex-wrap justify-center gap-3 text-red-500 font-mono border border-dashed border-red-500 p-2 bg-black">
              <span>[PENGATURAN DEV:</span>
              <button onClick={devFastForwardRedemption} className="underline hover:text-white cursor-pointer">
                PERCEPAT WAKTU
              </button>
              <span>|</span>
              <button onClick={devForceSystemRestore} className="underline hover:text-white cursor-pointer">
                PULIHKAN APLIKASI
              </button>
              <span>]</span>
            </div>
          )}
        </footer>
      </div>
    );
  }

  // --- NOMINAL WORKSPACE RENDER ---
  return (
    <div
      className={`min-h-screen bg-neutral-950 text-white font-mono flex flex-col justify-between p-4 md:p-8 select-none ${pulseActive ? 'animate-warning-pulse' : ''
        }`}
    >
      {/* 1. HEADER */}
      <header className="flex justify-between items-center border-b-4 border-white pb-6 mb-8">
        <div
          onClick={handleTitleClick}
          className="text-xl md:text-3xl font-black uppercase tracking-tighter cursor-pointer select-none hover:text-red-500 transition-colors"
          title="Klik 5x untuk Mode Pengembang"
        >
          BAJA APP {devMode && <span className="text-red-500 text-xs font-mono ml-2 border border-red-500 px-1 py-0.5">[DEV]</span>}
        </div>
        <div>
          <span
            className={`font-black text-sm md:text-base px-3 py-2 border-2 ${strikes > 0
              ? 'border-red-600 bg-red-950 text-red-500 animate-text-strobe'
              : 'border-white text-white'
              }`}
          >
            PELANGGARAN: [ {strikes} / 3 ]
          </span>
        </div>
      </header>

      {/* 2. MAIN WORKSPACE */}
      <main className="grid grid-cols-1 lg:grid-cols-2 gap-8 md:gap-12 flex-1 mb-8">
        {/* LEFT COLUMN: ACTIVE TASK PANEL */}
        <section className="flex flex-col h-full">
          <div
            className={`border-4 p-6 md:p-8 flex flex-col justify-between min-h-[380px] shadow-[6px_6px_0_0_#fff] bg-black ${strikes > 0 ? 'border-red-600 bg-neutral-950 shadow-[6px_6px_0_0_#dc2626]' : 'border-white'
              }`}
            style={{
              backgroundColor: strikes > 0 ? '#1f0307' : '#000000',
            }}
          >
            <div className="flex justify-between items-center text-xs text-neutral-400 border-b border-neutral-800 pb-3">
              <span className="font-bold">
                {strikes > 0 ? 'PERINGATAN' : 'SEDANG BERJALAN'}
              </span>
              <span className="font-mono text-[10px]">
                {activeTask ? 'AKTIF' : 'MENUNGGU'}
              </span>
            </div>

            <div className="my-auto py-6">
              {activeTask ? (
                <>
                  <h2 className="text-3xl md:text-5xl font-black tracking-tight uppercase leading-none mb-4 break-words">
                    {activeTask.name}
                  </h2>
                  <div className="text-5xl md:text-7xl font-black font-mono tracking-wider text-white select-all">
                    {formatTime(activeTask.remainingSeconds)}
                  </div>
                </>
              ) : (
                <div className="text-center py-6">
                  <h2 className="text-2xl md:text-3xl font-black text-neutral-500 uppercase tracking-tight mb-2">
                    BELUM ADA TUGAS
                  </h2>
                  <p className="text-xs text-neutral-400 font-mono">
                    Tidak ada tugas yang sedang berjalan.
                  </p>
                </div>
              )}
            </div>

            <div className="flex gap-4 border-t border-neutral-800 pt-6">
              <button
                disabled={!activeTask}
                onClick={handleCompleteActiveTask}
                className={`w-1/2 border-2 border-white bg-white text-black hover:bg-neutral-200 active:translate-y-0.5 transition-all uppercase font-black py-3 text-center text-sm shadow-[2px_2px_0_0_#808080] hover:shadow-none disabled:opacity-40 disabled:hover:bg-white disabled:cursor-not-allowed cursor-pointer`}
              >
                [ SELESAI ]
              </button>
              <button
                disabled={!activeTask}
                onClick={handleSkipActiveTask}
                className={`w-1/2 border-2 border-white bg-transparent text-white hover:bg-red-600 hover:border-red-600 active:translate-y-0.5 transition-all uppercase font-black py-3 text-center text-sm shadow-[2px_2px_0_0_#808080] hover:shadow-none disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:border-white disabled:cursor-not-allowed cursor-pointer`}
              >
                [ LEWATI ]
              </button>
            </div>
          </div>

          <div className="border-4 border-white p-6 mt-8 shadow-[6px_6px_0_0_#fff] bg-neutral-900 flex-1 flex flex-col justify-between">
            <div>
              <h3 className="font-black text-sm uppercase tracking-wider text-neutral-400 border-b border-neutral-800 pb-3 mb-4">
                DAFTAR TUGAS
              </h3>
              {upcomingTasks.length > 0 ? (
                <ul className="space-y-3 font-mono text-sm max-h-[220px] overflow-y-auto">
                  {upcomingTasks.map((t, idx) => (
                    <li key={t.id} className="flex justify-between items-center border-l-4 border-white pl-3 py-1">
                      <span className="font-bold">{String(idx + 1).padStart(2, '0')}. {t.name}</span>
                      <div className="flex items-center gap-3">
                        <span className="text-neutral-400">[{t.durationMinutes} MENIT]</span>
                        <button
                          onClick={() => handleDeleteTask(t.id)}
                          className="text-[10px] text-neutral-500 hover:text-red-500 border border-transparent hover:border-red-600 px-1 py-0.5 font-mono transition-colors cursor-pointer uppercase"
                          title="Hapus Tugas"
                        >
                          [X]
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="text-neutral-500 font-mono text-xs py-4 text-center">
                  BELUM ADA TUGAS YANG DIRENCANAKAN
                </div>
              )}
            </div>

            {tasks.length > 0 && devMode && (
              <div className="text-right mt-4 pt-4 border-t border-neutral-800">
                <button
                  onClick={devClearAllTasks}
                  className="text-[10px] text-red-500 hover:text-red-700 transition-colors uppercase font-mono cursor-pointer"
                >
                  [ HAPUS SEMUA TUGAS ]
                </button>
              </div>
            )}
          </div>
        </section>

        {/* RIGHT COLUMN: DIET CHECKLIST & TASK PLANNER */}
        <section className="flex flex-col gap-8">
          <div className="border-4 border-white p-6 shadow-[6px_6px_0_0_#fff] bg-neutral-900">
            <h3 className="font-black text-sm uppercase tracking-wider text-neutral-400 border-b border-neutral-800 pb-3 mb-6">
              CEK POLA MAKAN
            </h3>

            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-neutral-800 pb-4">
                <div className="font-black text-sm">
                  MAKAN SEHAT?
                </div>
                <div className="flex gap-2 font-mono text-xs">
                  <button
                    disabled={diet.makanBersih !== null}
                    onClick={() => handleDietCheck('makanBersih', 'YA')}
                    className={`px-4 py-2 border-2 border-white font-bold cursor-pointer transition-all ${diet.makanBersih === 'YA'
                      ? 'bg-white text-black'
                      : diet.makanBersih === 'TIDAK'
                        ? 'opacity-40 border-neutral-700 text-neutral-500'
                        : 'hover:bg-neutral-800'
                      }`}
                  >
                    [YA]
                  </button>
                  <button
                    disabled={diet.makanBersih !== null}
                    onClick={() => handleDietCheck('makanBersih', 'TIDAK')}
                    className={`px-4 py-2 border-2 font-bold cursor-pointer transition-all ${diet.makanBersih === 'TIDAK'
                      ? 'bg-red-600 border-red-600 text-white'
                      : diet.makanBersih === 'YA'
                        ? 'opacity-40 border-neutral-700 text-neutral-500'
                        : 'border-white hover:bg-neutral-800'
                      }`}
                  >
                    [TIDAK]
                  </button>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-neutral-800 pb-4">
                <div className="font-black text-sm">
                  MINUM AIR 2 LITER?
                </div>
                <div className="flex gap-2 font-mono text-xs">
                  <button
                    disabled={diet.air2L !== null}
                    onClick={() => handleDietCheck('air2L', 'YA')}
                    className={`px-4 py-2 border-2 border-white font-bold cursor-pointer transition-all ${diet.air2L === 'YA'
                      ? 'bg-white text-black'
                      : diet.air2L === 'TIDAK'
                        ? 'opacity-40 border-neutral-700 text-neutral-500'
                        : 'hover:bg-neutral-800'
                      }`}
                  >
                    [YA]
                  </button>
                  <button
                    disabled={diet.air2L !== null}
                    onClick={() => handleDietCheck('air2L', 'TIDAK')}
                    className={`px-4 py-2 border-2 font-bold cursor-pointer transition-all ${diet.air2L === 'TIDAK'
                      ? 'bg-red-600 border-red-600 text-white'
                      : diet.air2L === 'YA'
                        ? 'opacity-40 border-neutral-700 text-neutral-500'
                        : 'border-white hover:bg-neutral-800'
                      }`}
                  >
                    [TIDAK]
                  </button>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2">
                <div className="font-black text-sm">
                  TARGET PROTEIN TERCAPAI?
                </div>
                <div className="flex gap-2 font-mono text-xs">
                  <button
                    disabled={diet.proteinTercapai !== null}
                    onClick={() => handleDietCheck('proteinTercapai', 'YA')}
                    className={`px-4 py-2 border-2 border-white font-bold cursor-pointer transition-all ${diet.proteinTercapai === 'YA'
                      ? 'bg-white text-black'
                      : diet.proteinTercapai === 'TIDAK'
                        ? 'opacity-40 border-neutral-700 text-neutral-500'
                        : 'hover:bg-neutral-800'
                      }`}
                  >
                    [YA]
                  </button>
                  <button
                    disabled={diet.proteinTercapai !== null}
                    onClick={() => handleDietCheck('proteinTercapai', 'TIDAK')}
                    className={`px-4 py-2 border-2 font-bold cursor-pointer transition-all ${diet.proteinTercapai === 'TIDAK'
                      ? 'bg-red-600 border-red-600 text-white'
                      : diet.proteinTercapai === 'YA'
                        ? 'opacity-40 border-neutral-700 text-neutral-500'
                        : 'border-white hover:bg-neutral-800'
                      }`}
                  >
                    [TIDAK]
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="border-4 border-white p-6 shadow-[6px_6px_0_0_#fff] bg-neutral-900">
            <h3 className="font-black text-sm uppercase tracking-wider text-neutral-400 border-b border-neutral-800 pb-3 mb-6">
              TAMBAH TUGAS BARU
            </h3>

            <form onSubmit={handleAddTask} className="space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase text-neutral-400 mb-2">
                  NAMA TUGAS
                </label>
                <input
                  type="text"
                  required
                  value={taskName}
                  onChange={(e) => setTaskName(e.target.value)}
                  placeholder="CONTOH: OLAHRAGA"
                  className="w-full bg-black border-2 border-white p-3 font-bold text-white uppercase outline-none focus:border-red-600 rounded-none text-sm placeholder-neutral-700"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase text-neutral-400 mb-2">
                  DURASI (MENIT)
                </label>
                <input
                  type="number"
                  required
                  min="1"
                  value={taskDuration}
                  onChange={(e) => setTaskDuration(e.target.value)}
                  placeholder="CONTOH: 30"
                  className="w-full bg-black border-2 border-white p-3 font-bold text-white outline-none focus:border-red-600 rounded-none text-sm placeholder-neutral-700"
                />
              </div>

              <button
                type="submit"
                className="w-full bg-white text-black border-2 border-white font-black py-3 px-4 shadow-[3px_3px_0_0_#808080] hover:shadow-none active:translate-y-0.5 transition-all text-sm uppercase cursor-pointer"
              >
                [ TAMBAH TUGAS + ]
              </button>
            </form>
          </div>
        </section>
      </main>

      {/* 2.5 LOG DIAGNOSIS SISTEM */}
      <section className="border-4 border-white p-6 shadow-[6px_6px_0_0_#fff] bg-neutral-900 mb-8">
        <div className="flex justify-between items-center border-b border-neutral-800 pb-3 mb-4">
          <h3 className="font-black text-sm uppercase tracking-wider text-neutral-400">
            LOG DIAGNOSIS SISTEM
          </h3>
          {history.length > 0 && (
            <button
              onClick={() => { playSound('click'); setHistory([]); localStorage.removeItem(LOCAL_STORAGE_KEYS.HISTORY); }}
              className="text-[10px] text-neutral-500 hover:text-red-500 transition-colors uppercase font-mono cursor-pointer"
            >
              [ BERSIHKAN LOG ]
            </button>
          )}
        </div>
        {history.length > 0 ? (
          <div className="overflow-x-auto max-h-[200px] overflow-y-auto">
            <table className="w-full text-left font-mono text-xs border-collapse">
              <thead>
                <tr className="border-b border-neutral-800 text-neutral-500 uppercase">
                  <th className="py-2 font-bold w-1/4">WAKTU</th>
                  <th className="py-2 font-bold w-1/4">STATUS</th>
                  <th className="py-2 font-bold w-1/2">DIAGNOSIS</th>
                </tr>
              </thead>
              <tbody>
                {history.map((item) => {
                  let badgeColor = 'text-white border-white';
                  if (item.type === 'task_completed' || item.type === 'diet_success') {
                    badgeColor = 'text-emerald-500';
                  } else if (item.type === 'task_failed' || item.type === 'diet_failed') {
                    badgeColor = 'text-red-500';
                  } else if (item.type === 'lockout') {
                    badgeColor = 'text-red-600 bg-red-950 font-bold px-1';
                  } else if (item.type === 'redemption') {
                    badgeColor = 'text-cyan-500';
                  }

                  const timeStr = new Date(item.timestamp).toTimeString().split(' ')[0];
                  const dateStr = new Date(item.timestamp).toISOString().split('T')[0];

                  return (
                    <tr key={item.id} className="border-b border-neutral-800/50 hover:bg-neutral-800/30">
                      <td className="py-2 font-bold text-neutral-400">
                        {dateStr} {timeStr}
                      </td>
                      <td className="py-2">
                        <span className={badgeColor}>
                          [{item.type.toUpperCase()}]
                        </span>
                      </td>
                      <td className="py-2 text-white font-bold uppercase">
                        {item.detail}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="text-neutral-500 font-mono text-xs py-4 text-center">
            BELUM ADA AKTIVITAS DIAGNOSIS TERCATAT
          </div>
        )}
      </section>

      {/* 3. FOOTER */}
      <footer className="border-t-4 border-white pt-6 flex flex-col md:flex-row justify-between items-center gap-6 text-xs text-neutral-400">
        <div className="flex flex-col sm:flex-row gap-2 sm:gap-6 font-bold text-center sm:text-left items-center">
          <span className={strikes > 0 ? 'text-red-500 animate-text-strobe' : 'text-white'}>
            STATUS: {strikes > 0 ? 'PERINGATAN PELANGGARAN' : 'AMAN'}
          </span>
          <span className="hidden sm:inline">|</span>
          <span>WAKTU: {currentTime}</span>
          <span className="hidden sm:inline">|</span>
          <span>TANGGAL: {currentDate}</span>
          <span className="hidden sm:inline">|</span>
          <button
            onClick={() => { playSound('click'); setShowTutorial(true); setTutorialStep(1); }}
            className="underline hover:text-white cursor-pointer font-bold uppercase"
          >
            PANDUAN SISTEM
          </button>
        </div>

        {devMode && (
          <div className="flex flex-wrap justify-center gap-3 text-red-500 font-mono border border-dashed border-red-500 p-2 bg-red-950/20">
            <span>[JALAN PINTAS DEV:</span>
            <button onClick={devTriggerLockout} className="underline hover:text-white cursor-pointer">
              KUNCI APLIKASI
            </button>
            <span>|</span>
            <button onClick={devForceSystemRestore} className="underline hover:text-white cursor-pointer">
              PULIHKAN APLIKASI
            </button>
            <span>]</span>
          </div>
        )}
      </footer>
    </div>
  );
}
