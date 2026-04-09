import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { 
  BarChart, Bar, XAxis, YAxis, CartesianGrid, 
  Tooltip, Legend, ResponsiveContainer 
} from 'recharts';
import { RefreshCw, BarChart3, Database, Filter, Clock, AlertCircle } from 'lucide-react';
import { initializeApp } from "firebase/app";
import { getAuth, signInAnonymously, onAuthStateChanged } from "firebase/auth";
import { getFirestore, doc, setDoc, onSnapshot } from "firebase/firestore";

/**
 * CPN Issue Dashboard Q1 - Optimized Version
 * ระบบ Dashboard สำหรับติดตามงาน โดยซิงค์ข้อมูลจาก Google Sheets อัตโนมัติ
 */

// --- 1. CONFIGURATION ---
const firebaseConfig = {
  apiKey: "AIzaSyDZJFIM2a43q1WefeZF1NStrGAvwzsDq3Y",
  authDomain: "dashboard-5a974.firebaseapp.com",
  projectId: "dashboard-5a974",
  storageBucket: "dashboard-5a974.firebasestorage.app",
  messagingSenderId: "371534774236",
  appId: "1:371534774236:web:0bf27b3b6f05724d361919",
  measurementId: "G-KSMTHQF9E3"
};

const SHEET_URL = "https://docs.google.com/spreadsheets/d/1S-JKS6-mhyszlV6xJZsGgu_iBzgwbzxXfa4EJQ5kNJw/export?format=csv&gid=1771285265";
const APP_DOC_ID = "cpn-q1-dashboard-v1";
const MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const CHART_COLORS = { TN: '#bcaaa4', MKT: '#90caf9', TMIS: '#ffcc80' };

// --- 2. FIREBASE INITIALIZATION ---
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

// --- 3. MAIN COMPONENT ---
export default function App() {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [isPapaLoaded, setIsPapaLoaded] = useState(false);

  // Filter States
  const [fIssue, setFIssue] = useState('All');
  const [fStatus, setFStatus] = useState('All');
  const [fMonth, setFMonth] = useState('All');

  // Load PapaParse dynamically to avoid build resolution errors
  useEffect(() => {
    if (window.Papa) {
      setIsPapaLoaded(true);
    } else {
      const script = document.createElement('script');
      script.src = "https://cdnjs.cloudflare.com/ajax/libs/PapaParse/5.4.1/papaparse.min.js";
      script.async = true;
      script.onload = () => setIsPapaLoaded(true);
      document.body.appendChild(script);
    }
  }, []);

  // Helper: Format Date strings
  const formatToMonthYearEN = useCallback((dateStr) => {
    if (!dateStr || !dateStr.includes('-')) return dateStr;
    const [y, m] = dateStr.split('-');
    const monthIdx = parseInt(m, 10) - 1;
    return (monthIdx >= 0 && monthIdx < 12) ? `${MONTHS_EN[monthIdx]} ${y}` : dateStr;
  }, []);

  // Logic: Data Sync from Google Sheets
  const runSync = useCallback(async (auto = false) => {
    const Papa = window.Papa;
    if (!Papa) return;

    setIsSyncing(true);
    if (!auto) setLoading(true);

    try {
      const res = await fetch(SHEET_URL);
      const text = await res.text();
      
      if (text.includes("<!DOCTYPE html>")) throw new Error("Private Access Restricted");

      Papa.parse(text, {
        header: true,
        skipEmptyLines: true,
        complete: async (results) => {
          const parsed = results.data.filter(r => r.ID || r.ISSUE).map(row => ({
            ID: String(row['ID'] || '').trim(),
            ISSUE: String(row['ISSUE'] || '').trim(),
            Title: String(row['Title'] || '').trim(),
            Problem: String(row['Problem details'] || row['Problem'] || '').trim(),
            Status: String(row['Status'] || '').trim(),
            Created: String(row['Created'] || '').trim()
          }));

          if (parsed.length > 0) {
            setData(parsed);
            setLastUpdated(new Date().toLocaleString('en-US'));
            
            if (authReady && user) {
              try {
                const docRef = doc(db, 'artifacts', APP_DOC_ID, 'public', 'data', 'csv_uploads', 'latest_upload');
                await setDoc(docRef, { issues: parsed, updatedAt: new Date().toISOString() });
              } catch (e) {
                console.warn("Firebase update failed - functioning in sync mode.");
              }
            }
          }
          setIsSyncing(false);
          setLoading(false);
        }
      });
    } catch (e) {
      console.error("Sync Error:", e);
      setIsSyncing(false);
      setLoading(false);
    }
  }, [user, authReady]);

  // Firebase Authentication
  useEffect(() => {
    const initAuth = async () => {
      try {
        await signInAnonymously(auth);
      } catch (err) {
        console.warn("Auth bypass active - Direct Sync mode.");
        setAuthReady(false);
        if (isPapaLoaded) runSync(true);
      }
    };
    initAuth();

    const unsubAuth = onAuthStateChanged(auth, (u) => {
      if (u) {
        setUser(u);
        setAuthReady(true);
      }
    });
    return () => unsubAuth();
  }, [runSync, isPapaLoaded]);

  // Real-time listener for shared data
  useEffect(() => {
    if (!authReady || !user) return;

    const docRef = doc(db, 'artifacts', APP_DOC_ID, 'public', 'data', 'csv_uploads', 'latest_upload');
    const unsubSnap = onSnapshot(docRef, (snap) => {
      if (snap.exists()) {
        const cloudData = snap.data();
        setData(cloudData.issues || []);
        if (cloudData.updatedAt) setLastUpdated(new Date(cloudData.updatedAt).toLocaleString('en-US'));
      } else if (isPapaLoaded) {
        runSync(true);
      }
      setLoading(false);
    }, (err) => {
      console.warn("Firestore error - using sheet polling.");
      setLoading(false);
    });
    return () => unsubSnap();
  }, [user, authReady, runSync, isPapaLoaded]);

  // Auto-polling cycle
  useEffect(() => {
    const timer = setInterval(() => {
      if (isPapaLoaded) runSync(true);
    }, 60000);
    return () => clearInterval(timer);
  }, [runSync, isPapaLoaded]);

  // Process data for UI
  const { filtered, stats, chartData, filterOptions } = useMemo(() => {
    const f = data.filter(i => {
      return (fIssue === 'All' || i.ISSUE === fIssue) &&
             (fStatus === 'All' || i.Status === fStatus) &&
             (fMonth === 'All' || (i.Created && i.Created.startsWith(fMonth)));
    }).sort((a, b) => new Date(b.Created) - new Date(a.Created));

    const s = {};
    f.forEach(i => {
      const statusName = i.Status || 'Unknown';
      s[statusName] = (s[statusName] || 0) + 1;
    });

    const chartGroup = f.reduce((acc, i) => {
      if (!i.Created?.includes('-')) return acc;
      const mKey = i.Created.substring(0, 7);
      if (!acc[mKey]) acc[mKey] = { mKey, name: formatToMonthYearEN(mKey), TN: 0, MKT: 0, TMIS: 0 };
      if (acc[mKey][i.ISSUE] !== undefined) acc[mKey][i.ISSUE]++;
      return acc;
    }, {});

    return {
      filtered: f,
      stats: s,
      chartData: Object.values(chartGroup).sort((a, b) => a.mKey.localeCompare(b.mKey)),
      filterOptions: {
        issues: [...new Set(data.map(i => i.ISSUE).filter(x => x))].sort(),
        statuses: [...new Set(data.map(i => i.Status).filter(x => x))].sort(),
        months: [...new Set(data.map(i => i.Created?.substring(0, 7)).filter(d => d?.includes('-')))].sort().map(m => ({ val: m, lab: formatToMonthYearEN(m) }))
      }
    };
  }, [data, fIssue, fStatus, fMonth, formatToMonthYearEN]);

  const getStatusStyle = (s) => {
    const name = (s || "").toLowerCase();
    if (name.includes('complete')) return 'bg-emerald-50 text-emerald-600 border-emerald-100';
    if (name.includes('pending')) return 'bg-amber-50 text-amber-600 border-amber-100';
    return 'bg-slate-100 text-slate-600 border-slate-200';
  };

  return (
    <div className="min-h-screen bg-[#f8fafc] text-black p-4 md:p-8 font-sans">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Niramit:wght@300;400;500;600;700&display=swap');
        * { font-family: 'Niramit', sans-serif !important; }
      `}</style>

      <div className="max-w-7xl mx-auto space-y-8">
        
        {/* Header Section */}
        <div className="bg-white p-6 rounded-3xl shadow-sm border border-slate-100 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div className="space-y-1">
            <h1 className="text-3xl font-extrabold flex items-center gap-3">
              <BarChart3 className="text-blue-600" /> CPN Issue Dashboard Q1
            </h1>
            <div className="flex items-center text-slate-500 text-sm font-medium">
              <span className={`w-2 h-2 rounded-full mr-2 ${isSyncing ? 'bg-amber-400 animate-pulse' : 'bg-emerald-500'}`}></span>
              {isSyncing ? 'กำลังดึงข้อมูลล่าสุด...' : `อัปเดตล่าสุด: ${lastUpdated || 'กำลังเชื่อมต่อ...'}`}
              {!authReady && <span className="ml-2 text-[10px] text-amber-600 bg-amber-50 px-2 rounded-full font-bold uppercase">Direct Mode</span>}
            </div>
          </div>
          <button 
            onClick={() => runSync(false)} 
            disabled={isSyncing || !isPapaLoaded}
            className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white px-8 py-3 rounded-2xl font-bold transition-all shadow-lg active:scale-95"
          >
            <RefreshCw className={`w-5 h-5 ${isSyncing ? 'animate-spin' : ''}`} /> Sync Now
          </button>
        </div>

        {/* Filter Section */}
        <div className="bg-white p-6 rounded-3xl shadow-sm border border-slate-100 grid grid-cols-1 md:grid-cols-3 gap-6">
          <FilterItem label="แผนก (Department)" value={fIssue} setter={setFIssue} options={filterOptions.issues} />
          <FilterItem label="สถานะ (Status)" value={fStatus} setter={setFStatus} options={filterOptions.statuses} />
          <FilterItem label="เดือน-ปี (Month-Year)" value={fMonth} setter={setFMonth} options={filterOptions.months} />
        </div>

        {/* Stats Summary */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
          <StatCard label="Total Cases" value={filtered.length} color="text-rose-500" borderColor="border-rose-100" />
          {Object.entries(stats).sort((a,b)=>b[1]-a[1]).slice(0, 4).map(([label, val]) => (
            <StatCard key={label} label={label} value={val} color="text-black" />
          ))}
        </div>

        {/* Charts & Trends */}
        <div className="bg-white p-8 rounded-3xl shadow-sm border border-slate-100">
          <div className="flex items-center justify-between mb-8">
            <h2 className="text-xl font-bold flex items-center gap-2"><Clock className="text-blue-500" /> Monthly Issue Trends</h2>
            <div className="flex gap-4 text-[10px] font-bold uppercase tracking-widest">
              {Object.keys(CHART_COLORS).map(key => (
                <div key={key} className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full" style={{backgroundColor: CHART_COLORS[key]}}></span> {key}</div>
              ))}
            </div>
          </div>
          <div className="h-96 w-full">
            {chartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 0, right: 10, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fill: '#000000', fontSize: 12}} dy={10} />
                  <YAxis axisLine={false} tickLine={false} tick={{fill: '#000000', fontSize: 12}} />
                  <Tooltip cursor={{fill: '#f8fafc'}} content={<CustomTooltip />} />
                  <Bar dataKey="TN" fill={CHART_COLORS.TN} radius={[6, 6, 0, 0]} maxBarSize={45} />
                  <Bar dataKey="MKT" fill={CHART_COLORS.MKT} radius={[6, 6, 0, 0]} maxBarSize={45} />
                  <Bar dataKey="TMIS" fill={CHART_COLORS.TMIS} radius={[6, 6, 0, 0]} maxBarSize={45} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-slate-400 gap-3 italic">
                <AlertCircle size={48} className="opacity-20" /> ไม่พบข้อมูลในหมวดหมู่ที่เลือก
              </div>
            )}
          </div>
        </div>

        {/* Detail Table */}
        <div className="bg-white rounded-3xl shadow-sm border border-slate-100 overflow-hidden">
          <div className="px-8 py-6 border-b border-slate-50 flex justify-between items-center bg-slate-50/10">
            <h2 className="text-xl font-bold flex items-center gap-2"><Database className="text-emerald-500" /> Case Details</h2>
            <span className="bg-blue-50 text-blue-600 px-4 py-1.5 rounded-full text-[10px] font-extrabold uppercase tracking-widest">{filtered.length} รายการ</span>
          </div>
          <div className="overflow-x-auto max-h-[600px] scrollbar-thin">
            <table className="w-full text-sm text-left">
              <thead className="text-xs uppercase bg-slate-50 sticky top-0 z-10 border-b">
                <tr>
                  <th className="px-8 py-5 font-bold">ID</th>
                  <th className="px-8 py-5 font-bold">Dept</th>
                  <th className="px-8 py-5 font-bold min-w-[200px]">หัวข้อปัญหา</th>
                  <th className="px-8 py-5 font-bold min-w-[300px]">รายละเอียด</th>
                  <th className="px-8 py-5 font-bold">สถานะ</th>
                  <th className="px-8 py-5 font-bold">วันที่สร้าง</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {filtered.map((r, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/80 transition-colors group">
                    <td className="px-8 py-5 font-bold text-slate-900 align-top">{r.ID}</td>
                    <td className="px-8 py-5 align-top">
                      <span className={`px-3 py-1 rounded-lg text-[10px] font-extrabold tracking-wider ${
                        r.ISSUE === 'TN' ? 'bg-[#efebe9] text-[#5d4037]' : 
                        r.ISSUE === 'MKT' ? 'bg-blue-50 text-blue-600' : 
                        r.ISSUE === 'TMIS' ? 'bg-orange-50 text-orange-600' : 'bg-slate-100'
                      }`}>{r.ISSUE}</span>
                    </td>
                    <td className="px-8 py-5 font-bold text-slate-800 align-top leading-snug">{r.Title}</td>
                    <td className="px-8 py-5 text-slate-500 text-xs leading-relaxed align-top">{r.Problem}</td>
                    <td className="px-8 py-5 align-top">
                      <span className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-[10px] font-bold border ${getStatusStyle(r.Status)}`}>
                        <span className="w-1.5 h-1.5 rounded-full bg-current"></span> {r.Status}
                      </span>
                    </td>
                    <td className="px-8 py-5 text-slate-500 font-medium whitespace-nowrap align-top">{r.Created}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

// --- SUB-COMPONENTS ---
function FilterItem({ label, value, setter, options }) {
  return (
    <div className="space-y-2">
      <label className="text-xs font-bold uppercase tracking-widest text-slate-400 ml-1 flex items-center gap-1">
        <Filter size={12} /> {label}
      </label>
      <select 
        value={value} 
        onChange={e => setter(e.target.value)} 
        className="w-full bg-[#f8fafc] border border-slate-200 rounded-2xl p-4 font-bold text-black focus:ring-4 focus:ring-blue-500/10 outline-none cursor-pointer transition-all appearance-none"
      >
        <option value="All">All {label}s</option>
        {options.map(opt => (
          <option key={opt.val || opt} value={opt.val || opt}>{opt.lab || opt}</option>
        ))}
      </select>
    </div>
  );
}

function StatCard({ label, value, color, borderColor = "border-slate-100" }) {
  return (
    <div className={`bg-white p-6 rounded-3xl shadow-sm border ${borderColor} transition-all hover:shadow-md`}>
      <div className="text-[10px] font-bold text-slate-400 uppercase mb-1 truncate" title={label}>{label}</div>
      <div className={`text-4xl font-black ${color}`}>{value}</div>
    </div>
  );
}

function CustomTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-white p-4 border border-slate-100 shadow-2xl rounded-2xl border-l-4 border-l-blue-500">
      <p className="font-bold border-b pb-2 mb-2 text-black text-sm">{label}</p>
      {payload.map((e, i) => (
        <div key={i} className="flex items-center gap-3 py-1">
          <span className="w-2.5 h-2.5 rounded-full" style={{backgroundColor: e.color}}></span>
          <span className="font-semibold text-black text-xs">{e.name}: {e.value} Cases</span>
        </div>
      ))}
    </div>
  );
}