import React, { useState } from 'react';
import { 
  ShieldCheck, 
  Lock, 
  User, 
  Eye, 
  EyeOff, 
  LogIn, 
  AlertCircle, 
  CheckCircle2,
  AlertTriangle
} from 'lucide-react';
import { collection, getDocs } from 'firebase/firestore';
import { db } from '../firebase';
import { USERS_COLLECTION } from '../firestoreService';
import { AppUser } from '../types';
import { BrandLogo } from './BrandLogo';

interface LoginScreenProps {
  onLoginSuccess: (user: AppUser) => void;
  revocationNotice?: string | null;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({ onLoginSuccess, revocationNotice }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLogin = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError(null);

    if (!username.trim()) {
      setError('يرجى إدخال اسم المستخدم');
      return;
    }
    if (!password.trim()) {
      setError('يرجى إدخال كلمة المرور');
      return;
    }

    setIsLoading(true);
    const cleanUser = username.trim().toLowerCase();
    const cleanPass = password.trim();

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: username.trim(),
          password: password.trim(),
        }),
      });

      const data = await res.json();
      if (res.ok && data.user) {
        // Save user session in localStorage
        localStorage.setItem('arous_damascus_auth_user', JSON.stringify(data.user));
        onLoginSuccess(data.user);
        return;
      }

      // If server returned a specific inactive error, show it immediately
      if (res.status === 403) {
        throw new Error(data.error || 'هذا الحساب معطل حالياً من قِبل الإدارة');
      }

      // If server failed (e.g. 401 or network issue), fallback to checking Firestore directly
      try {
        const querySnapshot = await getDocs(collection(db, USERS_COLLECTION));
        let matchedUser: any = null;
        querySnapshot.forEach((docSnap) => {
          const u = docSnap.data();
          if (u.username?.toLowerCase() === cleanUser && String(u.password).trim() === cleanPass) {
            matchedUser = { ...u, id: docSnap.id };
          }
        });

        if (matchedUser) {
          if (matchedUser.status === 'inactive') {
            throw new Error('هذا الحساب معطل حالياً من قِبل الإدارة، يرجى مراجعة المسؤول');
          }

          const allowedBranches = matchedUser.allowed_branches && matchedUser.allowed_branches.length > 0
            ? matchedUser.allowed_branches
            : (matchedUser.branch === 'كافة الفروع' || matchedUser.role === 'admin'
                ? ['عصافرة', 'ميامي', 'سان ستيفانو']
                : [matchedUser.branch || 'عصافرة']);

          const safeUser: AppUser = {
            id: matchedUser.id,
            username: matchedUser.username,
            displayName: matchedUser.displayName,
            role: matchedUser.role || 'worker',
            branch: matchedUser.branch || (allowedBranches.length === 3 ? 'كافة الفروع' : allowedBranches[0]),
            allowed_branches: allowedBranches,
            status: matchedUser.status || 'active',
            created_at: matchedUser.created_at || new Date().toISOString(),
          };

          localStorage.setItem('arous_damascus_auth_user', JSON.stringify(safeUser));
          // Background sync to server
          fetch('/api/users/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ users: [safeUser] }),
          }).catch(() => {});

          onLoginSuccess(safeUser);
          return;
        }
      } catch (fsErr: any) {
        if (fsErr.message?.includes('معطل')) {
          throw fsErr;
        }
      }

      // Root Admin offline fallback
      if (cleanUser === 'ahmed' && cleanPass === '1234') {
        const adminUser: AppUser = {
          id: 'user_admin_ahmed',
          username: 'Ahmed',
          displayName: 'أحمد',
          role: 'admin',
          branch: 'كافة الفروع',
          allowed_branches: ['عصافرة', 'ميامي', 'سان ستيفانو'],
          status: 'active',
          created_at: new Date().toISOString(),
        };
        localStorage.setItem('arous_damascus_auth_user', JSON.stringify(adminUser));
        onLoginSuccess(adminUser);
        return;
      }

      throw new Error(data.error || 'اسم المستخدم أو كلمة المرور غير صحيحة');
    } catch (err: any) {
      console.error('Login error:', err);
      setError(err.message || 'تعذر تسجيل الدخول، تأكد من صحة البيانات أو تواصل مع المدير');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#111113] bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-stone-900 via-[#111113] to-black flex items-center justify-center p-4 font-['Cairo',sans-serif] text-stone-100">
      
      {/* Background Decorative Lighting */}
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 bg-red-900/15 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-10 right-10 w-64 h-64 bg-amber-600/10 rounded-full blur-3xl pointer-events-none" />

      <div className="relative w-full max-w-md bg-stone-900/90 backdrop-blur-xl border border-stone-800 rounded-3xl p-6 sm:p-8 shadow-2xl shadow-black/80">
        
        {/* Brand Crest & Title */}
        <div className="text-center space-y-3 mb-8">
          <div className="flex justify-center mb-2">
            <BrandLogo size="xl" />
          </div>

          <div>
            <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
              شركة عروس دمشق
            </h1>
            <p className="text-xs font-bold text-amber-400/90 mt-1">
             
            </p>
            <p className="text-[11px] text-stone-400 mt-1">
              
            </p>
          </div>
        </div>

        {/* Revocation Warning from Admin */}
        {revocationNotice && (
          <div className="mb-5 bg-amber-950/80 border border-amber-600 text-amber-200 p-3.5 rounded-2xl flex items-start gap-2.5 text-xs font-bold animate-in fade-in">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <span>{revocationNotice}</span>
          </div>
        )}

        {/* Error Alert */}
        {error && (
          <div className="mb-5 bg-red-950/70 border border-red-800/80 text-red-200 p-3.5 rounded-2xl flex items-start gap-2.5 text-xs font-bold animate-in fade-in">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Login Form */}
        <form onSubmit={handleLogin} className="space-y-4">
          
          {/* Username Input */}
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-stone-300 text-right">
              اسم المستخدم
            </label>
            <div className="relative">
              <input
                id="login-username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder=""
                className="w-full bg-stone-950/80 border border-stone-700/80 focus:border-red-600 focus:ring-2 focus:ring-red-600/20 text-white rounded-2xl px-4 py-3 text-sm placeholder-stone-500 transition outline-none pr-10"
                autoComplete="username"
                dir="auto"
              />
              <User className="w-4 h-4 text-stone-500 absolute right-3.5 top-3.5 pointer-events-none" />
            </div>
          </div>

          {/* Password Input */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-bold text-stone-300 text-right">
                كلمة المرور
              </label>
            </div>
            <div className="relative">
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder=""
                className="w-full bg-stone-950/80 border border-stone-700/80 focus:border-red-600 focus:ring-2 focus:ring-red-600/20 text-white rounded-2xl px-4 py-3 text-sm placeholder-stone-500 transition outline-none pr-10 pl-10"
                autoComplete="current-password"
                dir="ltr"
              />
              <Lock className="w-4 h-4 text-stone-500 absolute right-3.5 top-3.5 pointer-events-none" />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute left-3.5 top-3.5 text-stone-400 hover:text-stone-200 transition"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Submit Button */}
          <button
            id="login-submit-btn"
            type="submit"
            disabled={isLoading}
            className="w-full mt-2 bg-gradient-to-r from-red-800 via-red-700 to-rose-800 hover:from-red-700 hover:to-rose-700 active:scale-[0.98] text-white font-black py-3.5 rounded-2xl text-sm shadow-lg shadow-red-950/60 border border-red-500/30 flex items-center justify-center gap-2 transition disabled:opacity-50"
          >
            {isLoading ? (
              <div className="flex items-center gap-2">
                <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                <span>جاري التحقق وتسجيل الدخول...</span>
              </div>
            ) : (
              <>
                <LogIn className="w-4 h-4 text-amber-300" />
                <span>تسجيل الدخول </span>
              </>
            )}
          </button>
        </form>

        {/* Security & System Info Footer */}
        <div className="mt-6 pt-5 border-t border-stone-800/80 text-center space-y-1.5">
          <div className="flex items-center justify-center gap-1.5 text-stone-500 text-xs font-bold">
            <ShieldCheck className="w-3.5 h-3.5 text-amber-500/80" />
            <span></span>
          </div>
          <p className="text-[11px] text-stone-500 leading-relaxed">
           .
          </p>
        </div>

      </div>
    </div>
  );
};
