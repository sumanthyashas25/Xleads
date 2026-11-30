import {useState} from 'react';
import {firebaseGoogleSignIn} from '../services/googleAuth';
import {Shield, Sparkles, LogIn, ArrowRight, CheckCircle2, ExternalLink} from 'lucide-react';

interface LoginGateProps {
  onSignedIn: (user: any, token?: string) => void;
}

export function LoginGate({onSignedIn}: LoginGateProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showNewTabHint, setShowNewTabHint] = useState(false);

  const handleSignIn = async () => {
    try {
      setLoading(true);
      setError(null);
      setShowNewTabHint(false);
      const res = await firebaseGoogleSignIn();
      if (res) {
        onSignedIn(res.user);
      } else {
        setError('Google Sign-In was cancelled or failed.');
      }
    } catch (err: any) {
      const code = err?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setError('Sign-in popup was closed before completing. Please complete the Google sign-in prompt or try opening the app in a new browser tab.');
        setShowNewTabHint(true);
      } else if (code === 'auth/popup-blocked') {
        setError('Your browser blocked the Google sign-in popup. Allow popups for this site or open the app in a new tab.');
        setShowNewTabHint(true);
      } else {
        setError(err?.message || 'Authentication failed. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative min-h-screen w-full bg-[#0A0A0A] text-white flex flex-col justify-between overflow-hidden font-['Plus_Jakarta_Sans',sans-serif]">
      {/* Background industrial concrete & rust orange editorial glow */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-[#7C2D12]/40 via-[#0A0A0A]/90 to-[#0A0A0A] pointer-events-none" />
      <div className="absolute top-0 right-0 w-[600px] h-[600px] bg-[#EA580C]/10 rounded-full blur-[140px] pointer-events-none" />

      {/* Top Bar */}
      <header className="relative z-10 flex items-center justify-between px-8 py-6 border-b border-white/10 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <img src="/assets/xmax-logo-white.png" alt="X.MAX" className="h-9 w-auto object-contain" />
          <span className="text-xs uppercase tracking-[0.25em] text-[#F97316] font-semibold">Elite Agency Intelligence</span>
        </div>
        <div className="flex items-center gap-2 text-xs text-white/60 tracking-wider">
          <Shield className="w-4 h-4 text-[#F97316]" /> Secure Cloud Workspace
        </div>
      </header>

      {/* Hero Content (MK Consulting Rust Orange Industrial Editorial Style) */}
      <main className="relative z-10 flex-1 flex flex-col items-center justify-center px-6 py-12 max-w-5xl mx-auto text-center">
        <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-[#C2410C]/20 border border-[#F97316]/40 text-[#F97316] text-xs font-semibold uppercase tracking-widest mb-8 shadow-[0_0_20px_rgba(249,115,22,0.2)]">
          <Sparkles className="w-3.5 h-3.5" /> High-End Digital Marketing Lead Generation & CRM
        </div>

        <h1 className="text-5xl sm:text-7xl font-extrabold tracking-tight text-white mb-6 leading-[1.08]">
          DISCOVER & CONVERT <br />
          <span className="bg-gradient-to-r from-[#EA580C] via-[#F97316] to-[#FDBA74] bg-clip-text text-transparent">
            ELITE B2B CLIENTS
          </span>
        </h1>

        <p className="text-lg sm:text-xl text-white/70 max-w-2xl mx-auto mb-10 leading-relaxed font-light">
          Target mid-range to high-end companies, fine dining, luxury brands, and premium clinics with zero-budget Google intelligence, 5 km live geolocation, and AI-powered outreach.
        </p>

        {/* Feature Highlights Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 w-full max-w-3xl mb-12 text-left">
          <div className="p-5 rounded-xl bg-[#171717]/80 border border-white/10 backdrop-blur-sm">
            <div className="text-[#F97316] font-semibold text-sm mb-1 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4" /> High-End Target Filtering
            </div>
            <p className="text-xs text-white/60">Strictly filters out small mom-and-pop stores to focus on companies with high purchasing budget.</p>
          </div>
          <div className="p-5 rounded-xl bg-[#171717]/80 border border-white/10 backdrop-blur-sm">
            <div className="text-[#F97316] font-semibold text-sm mb-1 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4" /> Google Maps & Search Pro
            </div>
            <p className="text-xs text-white/60">Powered by official Google Places API and search grounding for verified business leads.</p>
          </div>
          <div className="p-5 rounded-xl bg-[#171717]/80 border border-white/10 backdrop-blur-sm">
            <div className="text-[#F97316] font-semibold text-sm mb-1 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4" /> WhatsApp Pitch Templates
            </div>
            <p className="text-xs text-white/60">Instant 1-tap WhatsApp outreach templates tailored for web design, SEO, and branding.</p>
          </div>
        </div>

        {/* Sign In CTA */}
        <div className="flex flex-col items-center gap-4">
          <button
            onClick={handleSignIn}
            disabled={loading}
            className="group relative inline-flex items-center gap-3 px-8 py-4 rounded-xl bg-gradient-to-r from-[#C2410C] via-[#EA580C] to-[#F97316] text-white font-bold text-base tracking-wide shadow-[0_10px_30px_rgba(234,88,12,0.4)] hover:shadow-[0_15px_40px_rgba(234,88,12,0.6)] transition-all duration-300 transform hover:-translate-y-0.5 active:translate-y-0 disabled:opacity-50 cursor-pointer"
          >
            {loading ? (
              <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
            ) : (
              <LogIn className="w-5 h-5" />
            )}
            <span>Sign In with Google Account</span>
            <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
          </button>

          {error && (
            <div className="text-xs text-red-300 bg-red-950/60 border border-red-900 px-4 py-3 rounded-lg max-w-md space-y-2">
              <p>{error}</p>
              {showNewTabHint && typeof window !== 'undefined' && (
                <a
                  href={window.location.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-[#F97316] hover:underline font-semibold"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Open App in New Tab to Sign In
                </a>
              )}
            </div>
          )}

          <p className="text-xs text-white/40 tracking-wider">
            Secure authentication via Firebase & Google OAuth. No credit card required.
          </p>
        </div>
      </main>

      {/* Footer */}
      <footer className="relative z-10 py-6 text-center text-xs text-white/40 border-t border-white/10">
        © {new Date().getFullYear()} x.max Digital Marketing & Creative Agency. All rights reserved.
      </footer>
    </div>
  );
}
