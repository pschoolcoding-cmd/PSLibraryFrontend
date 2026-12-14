import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Html5Qrcode } from 'html5-qrcode';
import Loader from '../components/Loader';
import Navbar from '../components/Navbar';
import { useAuth } from '../context/AuthContext';
import {
  ArrowLeft,
  Camera,
  Square,
  Search,
  RotateCcw,
  BookOpen,
  Zap,
  CheckCircle2,
  XCircle,
  Volume2,
  VolumeX,
  Trash2,
  ExternalLink,
  PlusCircle
} from 'lucide-react';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';
const BULLET_COOLDOWN_MS = 2200;

function playScannerBeep(found) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = found ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(found ? 880 : 320, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (found ? 0.14 : 0.22));
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (found ? 0.15 : 0.23));
    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 300);
  } catch {
    // Ignore audio errors when browser blocks autoplay audio
  }
}

const ScannerSearch = () => {
  const navigate = useNavigate();
  const { token, reader, canAddBooks } = useAuth();

  const [slots, setSlots] = useState(Array(13).fill(''));
  const [books, setBooks] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [isScanning, setIsScanning] = useState(false);

  // Bullet Mode state (continuous camera + instant lookup + ready for next barcode)
  const [bulletMode, setBulletMode] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [bulletStatus, setBulletStatus] = useState(null);
  // bulletStatus shape: { state: 'waiting' | 'searching' | 'found' | 'not_found' | 'invalid', code, books, message, scannedAt }
  const [scanHistory, setScanHistory] = useState([]);
  const [scanFlash, setScanFlash] = useState(''); // '' | 'found' | 'not_found'

  const scannerRef = useRef(null);
  const bulletModeRef = useRef(bulletMode);
  const soundEnabledRef = useRef(soundEnabled);
  const lastScanRef = useRef({ code: '', time: 0 });
  const inFlightCodeRef = useRef('');
  const flashTimerRef = useRef(null);

  useEffect(() => {
    bulletModeRef.current = bulletMode;
  }, [bulletMode]);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    return () => {
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
      if (scannerRef.current) {
        scannerRef.current.stop().catch(() => {});
      }
    };
  }, []);

  const buildHeaders = useCallback(() => {
    const headers = { 'x-api-key': import.meta.env.VITE_API_KEY || '' };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    if (reader?._id) {
      headers['x-requester-id'] = reader._id;
      headers['x-requester-role'] = reader.role || 'reader';
    }
    return headers;
  }, [token, reader]);

  const triggerFlash = (kind) => {
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    setScanFlash(kind);
    flashTimerRef.current = setTimeout(() => setScanFlash(''), 650);
  };

  const performSearch = useCallback(
    async (currentSlots) => {
      setLoading(true);
      setError(null);
      try {
        let pattern = currentSlots.map((s) => (s === '' ? '.' : s)).join('');
        pattern = pattern.replace(/\.*$/, '');

        if (pattern === '') {
          setBooks([]);
          setLoading(false);
          return [];
        }

        const response = await fetch(`${API_BASE_URL}/books?bid=${encodeURIComponent(pattern)}&limit=100`, {
          headers: buildHeaders()
        });

        if (!response.ok) throw new Error('Search failed');

        const result = await response.json();
        const foundBooks = Array.isArray(result?.data) ? result.data : [];
        setBooks(foundBooks);
        if (bulletModeRef.current) {
          setBulletStatus({
            state: foundBooks.length > 0 ? 'found' : 'not_found',
            code: pattern,
            books: foundBooks,
            message:
              foundBooks.length > 0
                ? 'Book found — waiting for next barcode'
                : `No book found for ${pattern} — waiting for next barcode`,
            scannedAt: new Date()
          });
        }
        return foundBooks;
      } catch (err) {
        setError(err.message);
        return [];
      } finally {
        setLoading(false);
      }
    },
    [buildHeaders]
  );

  // Lookup handler specifically for continuous Bullet Mode
  const handleBulletScan = useCallback(
    async (rawText) => {
      const cleanText = String(rawText || '').trim();
      const digits = cleanText.replace(/[^0-9]/g, '');
      const isStandardIsbn = digits.length === 13 || digits.length === 10;
      const lookupCode = isStandardIsbn ? digits : cleanText;

      if (!lookupCode || (!isStandardIsbn && cleanText.length < 4)) {
        const now = Date.now();
        if (
          lastScanRef.current.code === cleanText &&
          now - lastScanRef.current.time < BULLET_COOLDOWN_MS
        ) {
          return;
        }
        lastScanRef.current = { code: cleanText, time: now };
        setBulletStatus({
          state: 'invalid',
          code: cleanText,
          books: [],
          message: `Unrecognized barcode "${cleanText}". Ready for next barcode.`,
          scannedAt: new Date()
        });
        return;
      }

      const now = Date.now();
      // Ignore repeated frames of the exact same barcode while in cooldown or currently fetching
      if (inFlightCodeRef.current === lookupCode) return;
      if (
        lastScanRef.current.code === lookupCode &&
        now - lastScanRef.current.time < BULLET_COOLDOWN_MS
      ) {
        return;
      }

      lastScanRef.current = { code: lookupCode, time: now };
      inFlightCodeRef.current = lookupCode;

      // Sync manual digit slots visually when 10 or 13 digit ISBN is read
      if (isStandardIsbn) {
        const newSlots = Array(13).fill('');
        digits.split('').forEach((char, i) => {
          if (i < 13) newSlots[i] = char;
        });
        setSlots(newSlots);
      }

      setError(null);
      setBulletStatus({
        state: 'searching',
        code: lookupCode,
        books: [],
        message: 'Checking catalog...',
        scannedAt: new Date()
      });

      try {
        const res = await fetch(
          `${API_BASE_URL}/books?bid=${encodeURIComponent(lookupCode)}&limit=100`,
          { headers: buildHeaders() }
        );
        if (!res.ok) throw new Error('Catalog lookup failed');
        const result = await res.json();
        let matched = Array.isArray(result?.data) ? result.data : [];

        // If a SUX barcode like 978...-1 didn't match directly, also try its base ISBN before '-'
        if (matched.length === 0 && cleanText.includes('-')) {
          const basePart = cleanText.split('-')[0].trim();
          if (basePart) {
            const baseRes = await fetch(
              `${API_BASE_URL}/books?bid=${encodeURIComponent(basePart)}&limit=100`,
              { headers: buildHeaders() }
            );
            if (baseRes.ok) {
              const baseJson = await baseRes.json();
              matched = Array.isArray(baseJson?.data) ? baseJson.data : [];
            }
          }
        }

        setBooks(matched);
        const scannedAt = new Date();
        const found = matched.length > 0;

        if (soundEnabledRef.current) {
          playScannerBeep(found);
        }
        triggerFlash(found ? 'found' : 'not_found');

        setBulletStatus({
          state: found ? 'found' : 'not_found',
          code: lookupCode,
          books: matched,
          message: found
            ? `${matched.length === 1 ? 'Book found' : `${matched.length} matching records found`} — waiting for next barcode`
            : `There is no book with barcode ${lookupCode} in catalog — waiting for next barcode`,
          scannedAt
        });

        setScanHistory((prev) => [
          {
            id: `${lookupCode}-${scannedAt.getTime()}`,
            code: lookupCode,
            found,
            book: matched[0] || null,
            matchCount: matched.length,
            scannedAt
          },
          ...prev.slice(0, 29)
        ]);
      } catch (err) {
        setBulletStatus({
          state: 'not_found',
          code: lookupCode,
          books: [],
          message: err.message || 'Lookup failed — waiting for next barcode',
          scannedAt: new Date()
        });
      } finally {
        if (inFlightCodeRef.current === lookupCode) {
          inFlightCodeRef.current = '';
        }
      }
    },
    [buildHeaders]
  );

  const handleSingleScanSuccess = useCallback(
    (text) => {
      const digits = text.replace(/[^0-9]/g, '');
      if (digits.length === 13 || digits.length === 10) {
        const newSlots = Array(13).fill('');
        digits.split('').forEach((char, i) => {
          if (i < 13) newSlots[i] = char;
        });
        setSlots(newSlots);
        performSearch(newSlots);
      } else {
        setError(`Invalid Barcode: ${text}. Expected 10 or 13 digits.`);
      }
    },
    [performSearch]
  );

  const startScanner = useCallback(async () => {
    if (isScanning) return;
    setIsScanning(true);
    setError(null);
    if (bulletModeRef.current) {
      setBulletStatus((prev) =>
        prev || {
          state: 'waiting',
          code: '',
          books: [],
          message: 'Camera active — point at any book barcode...',
          scannedAt: new Date()
        }
      );
    }
    try {
      // Ensure any previous instance is cleaned up before starting
      if (scannerRef.current) {
        await scannerRef.current.stop().catch(() => {});
      }
      const scanner = new Html5Qrcode('reader');
      scannerRef.current = scanner;
      await scanner.start(
        { facingMode: 'environment' },
        {
          fps: bulletModeRef.current ? 12 : 10,
          qrbox: { width: 260, height: 150 }
        },
        (decodedText) => {
          if (bulletModeRef.current) {
            handleBulletScan(decodedText);
          } else {
            handleSingleScanSuccess(decodedText);
            scanner
              .stop()
              .then(() => {
                setIsScanning(false);
              })
              .catch((err) => console.error(err));
          }
        },
        () => {}
      );
    } catch {
      setError('Camera access failed. Please ensure camera permissions are granted.');
      setIsScanning(false);
    }
  }, [isScanning, handleBulletScan, handleSingleScanSuccess]);

  const stopScanner = async () => {
    if (scannerRef.current) {
      try {
        await scannerRef.current.stop();
        setIsScanning(false);
      } catch (err) {
        console.error('Stop scanner error:', err);
        setIsScanning(false);
      }
    }
  };

  const handleToggleBulletMode = async () => {
    const nextMode = !bulletMode;
    setBulletMode(nextMode);
    bulletModeRef.current = nextMode;
    lastScanRef.current = { code: '', time: 0 };
    inFlightCodeRef.current = '';
    setError(null);

    if (nextMode) {
      setBulletStatus({
        state: 'waiting',
        code: '',
        books: [],
        message: 'Bullet Mode active — camera stays on and waits for each barcode.',
        scannedAt: new Date()
      });
      if (!isScanning) {
        await startScanner();
      }
    } else {
      setBulletStatus(null);
    }
  };

  const handleSlotChange = (index, value) => {
    const char = value.slice(-1);
    const newSlots = [...slots];
    newSlots[index] = char;
    setSlots(newSlots);

    if (char && index < 12) {
      const nextInput = document.getElementById(`slot-${index + 1}`);
      if (nextInput) nextInput.focus();
    }
  };

  const handleKeyDown = (index, e) => {
    if (e.key === 'Backspace' && !slots[index] && index > 0) {
      const prevInput = document.getElementById(`slot-${index - 1}`);
      if (prevInput) prevInput.focus();
    }
    if (e.key === 'Enter') {
      performSearch(slots);
    }
  };

  return (
    <div className="min-h-screen w-full bg-[var(--bg-app)] text-[var(--text-primary)] pt-20 pb-12 px-4 sm:px-8 flex flex-col items-center">
      <Navbar />

      <div className="max-w-5xl w-full space-y-6">
        {/* Page Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[var(--border-color)]">
          <div className="flex items-center gap-3">
            <button
              onClick={() => navigate('/search')}
              className="cw-btn px-3 py-1.5 text-xs flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Catalogue</span>
            </button>
            <h1 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)]">
              Barcode &amp; ISBN-13 Lookup
            </h1>
          </div>

          {/* Mode Switcher: Single Scan vs Bullet Mode */}
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleToggleBulletMode}
              className={`px-3.5 py-1.5 rounded text-xs font-bold flex items-center gap-1.5 border transition-colors cursor-pointer ${
                bulletMode
                  ? 'bg-[#3b9c88] hover:bg-[#318473] text-white border-[#2d7a6b]'
                  : 'bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border-[var(--border-color)]'
              }`}
              title="Keep camera always on and rapidly identify each scanned book one after another"
            >
              <Zap className={`w-3.5 h-3.5 ${bulletMode ? 'fill-white' : 'text-amber-500'}`} />
              <span>Bullet Mode: {bulletMode ? 'ON' : 'OFF'}</span>
            </button>

            {bulletMode && (
              <button
                type="button"
                onClick={() => setSoundEnabled((s) => !s)}
                className="cw-btn px-2.5 py-1.5 text-xs"
                title={soundEnabled ? 'Mute scan beep' : 'Enable scan beep'}
              >
                {soundEnabled ? (
                  <Volume2 className="w-3.5 h-3.5 text-[#3b9c88]" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                )}
              </button>
            )}
          </div>
        </div>

        {/* Camera Scanner & Live Bullet Mode Panel */}
        <div
          className={`bg-[var(--bg-elevated)] border rounded-lg p-5 sm:p-6 transition-colors ${
            bulletMode ? 'border-[#3b9c88]/50' : 'border-[var(--border-color)]'
          }`}
        >
          <div className={bulletMode ? 'grid grid-cols-1 lg:grid-cols-12 gap-6 items-start' : 'flex flex-col items-center gap-4'}>
            {/* Left / Center: Camera Viewport + Start/Stop */}
            <div className={bulletMode ? 'lg:col-span-6 flex flex-col items-center gap-3.5' : 'flex flex-col items-center gap-4 w-full'}>
              {bulletMode && (
                <div className="w-full flex items-center justify-between text-xs px-1">
                  <span className="inline-flex items-center gap-1.5 font-bold uppercase tracking-wider text-[#3b9c88]">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        isScanning ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'
                      }`}
                    />
                    {isScanning ? 'Bullet Camera Always On' : 'Bullet Camera Paused'}
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)] font-mono">
                    Continuous Read
                  </span>
                </div>
              )}

              <div
                id="reader"
                className={`w-full max-w-[440px] aspect-video bg-[var(--bg-secondary)] rounded border-2 overflow-hidden transition-colors ${
                  scanFlash === 'found'
                    ? 'border-emerald-500'
                    : scanFlash === 'not_found'
                    ? 'border-rose-500'
                    : bulletMode
                    ? 'border-[#3b9c88]/60'
                    : 'border-dashed border-[var(--border-strong)]'
                } ${isScanning ? 'block' : 'hidden'}`}
              />

              {!isScanning ? (
                <button
                  onClick={startScanner}
                  className={`${
                    bulletMode
                      ? 'bg-[#3b9c88] hover:bg-[#318473]'
                      : 'bg-[#337ab7] hover:bg-[#286090]'
                  } text-white px-6 py-2.5 rounded text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer`}
                >
                  <Camera className="w-4 h-4" />
                  <span>
                    {bulletMode ? 'Start Bullet Mode Camera' : 'Start Camera Barcode Scanner'}
                  </span>
                </button>
              ) : (
                <button
                  onClick={stopScanner}
                  className="cw-btn-danger px-6 py-2.5 rounded text-xs font-semibold flex items-center gap-2 cursor-pointer"
                >
                  <Square className="w-4 h-4" />
                  <span>Stop Camera Scanner</span>
                </button>
              )}

              <p className="text-[var(--text-secondary)] text-xs text-center">
                {bulletMode
                  ? 'Camera stays running continuously. Hold up one book after another to identify each copy instantly.'
                  : "Align the book's 10-digit or 13-digit ISBN barcode within the camera frame."}
              </p>
            </div>

            {/* Right (Bullet Mode Only): Instant Live Detection Card & Waiting Indicator */}
            {bulletMode && (
              <div className="lg:col-span-6 flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                    Live Scan Result
                  </h2>
                  {isScanning && (
                    <span className="text-[11px] font-semibold text-emerald-500 flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" />
                      Waiting for next barcode...
                    </span>
                  )}
                </div>

                {!bulletStatus || bulletStatus.state === 'waiting' ? (
                  <div className="bg-[var(--bg-secondary)] border border-dashed border-[var(--border-strong)] rounded-md p-6 text-center space-y-2">
                    <Zap className="w-7 h-7 text-[#3b9c88] mx-auto" />
                    <p className="text-sm font-bold text-[var(--text-primary)]">
                      Ready to Scan
                    </p>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Point the camera at any book barcode. As soon as it reads, the book details (or &ldquo;No book found&rdquo;) will appear here automatically.
                    </p>
                  </div>
                ) : bulletStatus.state === 'searching' ? (
                  <div className="bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-md p-6 flex items-center gap-4">
                    <div className="w-6 h-6 border-2 border-[#337ab7]/25 border-t-[#337ab7] rounded-full animate-spin shrink-0" />
                    <div>
                      <p className="text-xs font-mono font-bold text-[var(--accent-primary)]">
                        Barcode: {bulletStatus.code}
                      </p>
                      <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                        Looking up book in catalog...
                      </p>
                    </div>
                  </div>
                ) : bulletStatus.state === 'found' ? (
                  <div className="bg-emerald-500/10 border border-emerald-500/35 rounded-md p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-500">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        Book Found
                      </span>
                      <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                        {bulletStatus.code}
                      </span>
                    </div>

                    {bulletStatus.books.slice(0, 2).map((b) => (
                      <div
                        key={b._id || b.bid}
                        className="flex gap-3.5 bg-[var(--bg-elevated)] border border-[var(--border-color)] rounded p-3"
                      >
                        <div className="w-16 h-24 shrink-0 bg-[var(--bg-secondary)] rounded border border-[var(--border-color)] overflow-hidden flex items-center justify-center">
                          {b.image ? (
                            <img src={b.image} alt={b.name} className="w-full h-full object-cover" />
                          ) : (
                            <BookOpen className="w-5 h-5 text-[var(--text-muted)]" />
                          )}
                        </div>
                        <div className="flex-1 min-w-0 flex flex-col justify-between">
                          <div>
                            <h3 className="text-sm font-bold text-[var(--text-primary)] line-clamp-2">
                              {b.name}
                            </h3>
                            <p className="text-xs text-[#3b9c88] font-medium truncate mt-0.5">
                              {b.author || 'Unknown Author'}
                            </p>
                            <div className="flex flex-wrap items-center gap-2 mt-1.5">
                              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--bg-secondary)] border border-[var(--border-color)] text-[var(--text-secondary)]">
                                {(b.bid || '').split('-')[0]}
                              </span>
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#337ab7]/15 text-[#337ab7] border border-[#337ab7]/30">
                                {b.copyCount || 1} {(b.copyCount || 1) === 1 ? 'copy' : 'copies'}
                              </span>
                              {typeof b.availableCopies === 'number' && (
                                <span
                                  className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                                    b.availableCopies > 0
                                      ? 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30'
                                      : 'bg-amber-500/15 text-amber-500 border-amber-500/30'
                                  }`}
                                >
                                  {b.availableCopies > 0
                                    ? `${b.availableCopies} available`
                                    : 'All borrowed'}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="pt-2">
                            <button
                              type="button"
                              onClick={() => navigate(`/book/${b._id || b.bid}`)}
                              className="cw-btn-primary py-1 px-2.5 text-[11px] inline-flex items-center gap-1"
                            >
                              <span>Open Book</span>
                              <ExternalLink className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}

                    <p className="text-[11px] text-emerald-500 font-medium">
                      Ready — waiting for next barcode...
                    </p>
                  </div>
                ) : (
                  <div className="bg-rose-500/10 border border-rose-500/35 rounded-md p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-rose-500">
                        <XCircle className="w-4 h-4 shrink-0" />
                        No Book Found
                      </span>
                      <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                        {bulletStatus.code}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--text-primary)] font-medium">
                      There is no book in the catalog matching barcode{' '}
                      <span className="font-mono font-bold">{bulletStatus.code}</span>.
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] text-[var(--text-secondary)]">
                        Camera stays active — waiting for next barcode...
                      </span>
                      {canAddBooks && (
                        <button
                          type="button"
                          onClick={() => navigate('/add')}
                          className="cw-btn py-1 px-2.5 text-[11px] font-semibold inline-flex items-center gap-1"
                        >
                          <PlusCircle className="w-3 h-3 text-[#3b9c88]" />
                          <span>Add Book</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Bullet Mode Session Scan Log */}
        {bulletMode && scanHistory.length > 0 && (
          <div className="bg-[var(--bg-elevated)] border border-[var(--border-color)] rounded-lg overflow-hidden">
            <div className="px-4 py-3 bg-[var(--bg-secondary)] border-b border-[var(--border-color)] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Zap className="w-3.5 h-3.5 text-[#3b9c88]" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
                  Bullet Scan Log ({scanHistory.length})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setScanHistory([])}
                className="text-[11px] font-semibold text-[var(--text-secondary)] hover:text-rose-500 inline-flex items-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                <span>Clear Log</span>
              </button>
            </div>

            <div className="divide-y divide-[var(--border-color)] max-h-72 overflow-y-auto">
              {scanHistory.map((item) => (
                <div
                  key={item.id}
                  className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs hover:bg-[var(--bg-hover)] transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {item.found ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    ) : (
                      <XCircle className="w-4 h-4 text-rose-500 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <p className="font-semibold text-[var(--text-primary)] truncate">
                        {item.found ? item.book?.name : 'No book in catalog'}
                      </p>
                      <p className="text-[11px] text-[var(--text-secondary)] font-mono truncate">
                        {item.code}
                        {item.found && item.book?.author ? ` • ${item.book.author}` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className="text-[10px] font-mono text-[var(--text-muted)]">
                      {item.scannedAt.toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit'
                      })}
                    </span>
                    {item.found && item.book && (
                      <button
                        type="button"
                        onClick={() => navigate(`/book/${item.book._id || item.book.bid}`)}
                        className="cw-btn py-1 px-2 text-[11px]"
                      >
                        Open
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Manual ISBN-13 Pattern Search */}
        <div className="bg-[var(--bg-elevated)] border border-[var(--border-color)] rounded-lg p-6 space-y-5">
          <div className="flex items-center justify-between border-b border-[var(--border-color)] pb-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
              ISBN-13 Digit Pattern Matcher
            </h3>
            <span className="text-[11px] text-[var(--text-muted)]">
              Leave unknown positions blank for wildcard matching
            </span>
          </div>

          <div className="grid grid-cols-7 sm:flex sm:flex-wrap justify-center gap-2">
            {slots.map((slot, idx) => (
              <div key={idx} className="flex flex-col items-center gap-1">
                <input
                  id={`slot-${idx}`}
                  type="text"
                  maxLength="1"
                  value={slot}
                  onChange={(e) => handleSlotChange(idx, e.target.value)}
                  onKeyDown={(e) => handleKeyDown(idx, e)}
                  className={`w-10 h-12 text-center text-base font-bold font-mono rounded border transition-colors ${
                    slot
                      ? 'bg-[#337ab7] border-[#286090] text-white'
                      : 'bg-[var(--bg-input)] border-[var(--border-color)] text-[var(--text-primary)]'
                  }`}
                  placeholder="·"
                />
                <span className="text-[10px] text-[var(--text-muted)] font-mono">{idx + 1}</span>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap justify-center gap-2.5 pt-2">
            <button
              onClick={() => performSearch(slots)}
              disabled={loading || slots.every((s) => s === '')}
              className="bg-[#3b9c88] hover:bg-[#318473] disabled:opacity-50 text-white px-6 py-2 rounded text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Search className="w-3.5 h-3.5" />
              <span>{loading ? 'Searching...' : 'Search Pattern'}</span>
            </button>
            <button
              onClick={() => {
                setSlots(Array(13).fill(''));
                setBooks([]);
                setBulletStatus(
                  bulletMode
                    ? {
                        state: 'waiting',
                        code: '',
                        books: [],
                        message: 'Cleared — waiting for next barcode...',
                        scannedAt: new Date()
                      }
                    : null
                );
              }}
              className="cw-btn px-4 py-2 text-xs flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Clear Digits</span>
            </button>
          </div>
        </div>

        {/* Error Banner */}
        {error && (
          <div className="p-3.5 rounded border bg-[var(--danger-bg)] border-[var(--danger-border)] text-[var(--danger-text)] text-xs font-semibold text-center">
            {error}
          </div>
        )}

        {/* Matching Books Results (shown in Single Scan / Manual mode) */}
        {!bulletMode && (
          loading ? (
            <div className="flex justify-center py-16">
              <Loader text="Searching catalog records..." />
            </div>
          ) : books.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {books.map((book) => (
                <div
                  key={book.bid || book._id}
                  className="flex bg-[var(--bg-elevated)] border border-[var(--border-color)] rounded-lg overflow-hidden p-4 gap-4 hover:border-[var(--border-strong)] transition-colors"
                >
                  <div className="w-20 h-28 shrink-0 bg-[var(--bg-secondary)] rounded border border-[var(--border-color)] overflow-hidden flex items-center justify-center">
                    {book.image ? (
                      <img src={book.image} alt={book.name} className="w-full h-full object-cover" />
                    ) : (
                      <BookOpen className="w-6 h-6 text-[var(--text-muted)]" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0 flex flex-col justify-between">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-sm font-bold text-[var(--text-primary)] line-clamp-2">
                          {book.name}
                        </h3>
                        {book.copyCount > 1 && (
                          <span className="cw-badge-info shrink-0">{book.copyCount} copies</span>
                        )}
                      </div>
                      <p className="text-xs text-[#3b9c88] font-medium mt-0.5 truncate">
                        {book.author}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)] font-mono mt-1">
                        ISBN: {(book.bid || '').split('-')[0]}
                      </p>
                    </div>

                    <div className="pt-2">
                      <button
                        onClick={() => navigate(`/book/${book._id}`)}
                        className="cw-btn-primary py-1.5 px-3 text-xs"
                      >
                        Open Book Record
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            !loading &&
            slots.some((s) => s !== '') && (
              <div className="bg-[var(--bg-elevated)] border border-[var(--border-color)] rounded-lg p-10 text-center space-y-2">
                <p className="text-sm font-bold text-[var(--text-primary)]">
                  No books match this ISBN pattern
                </p>
                <p className="text-xs text-[var(--text-secondary)]">
                  Check the entered digits or try searching by title in the main catalogue.
                </p>
              </div>
            )
          )
        )}
      </div>
    </div>
  );
};

export default ScannerSearch;
