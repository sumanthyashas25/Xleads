import {useState} from 'react';
import {BusinessRecord} from '../types/leads';
import {MessageSquare, Copy, Check, ExternalLink, Sparkles, X} from 'lucide-react';

interface WhatsAppTemplatesModalProps {
  business: BusinessRecord | null;
  isOpen: boolean;
  onClose: () => void;
}

export const WHATSAPP_TEMPLATES = [
  {
    id: 't1',
    title: 'Website Redesign & Conversion Pitch (Luxury / High-End)',
    category: 'Website & UI/UX',
    body: `Hello {{name}} Team,\n\nI was reviewing your online presence in {{area}} and noticed an incredible opportunity to elevate your digital flagship. As a premier establishment, your website should match the exceptional quality of your physical experience.\n\nAt x.max Agency, we specialize in crafting high-conversion digital flagships and luxury brand experiences that turn visitors into high-value clients. Would you be open to a quick 10-minute concept walkthrough this week?\n\nBest regards,\nx.max Digital Marketing & Creative Agency`,
  },
  {
    id: 't2',
    title: 'SEO & Google Map Dominance Pitch',
    category: 'SEO & Traffic',
    body: `Hi {{name}},\n\nI noticed your business in {{area}} has wonderful customer feedback, but potential clients searching for top-tier services nearby might be missing your official portal.\n\nWe help elite brands in {{area}} dominate local search rankings and Google Maps visibility to capture high-intent clientele. Let's discuss how we can boost your inbound enquiries by 3x this quarter.\n\nBest,\nx.max Digital Marketing & Creative Agency`,
  },
  {
    id: 't3',
    title: 'Social Media & Brand Identity Aesthetic',
    category: 'Branding & Social',
    body: `Hello {{name}},\n\nYour brand at {{area}} has fantastic potential. We build striking, editorial-grade social media campaigns and visual identities that resonate with high-end clientele.\n\nWould you be open to seeing a bespoke portfolio of how we transform premium brands into category leaders?\n\nWarm regards,\nx.max Digital Marketing & Creative Agency`,
  },
  {
    id: 't4',
    title: 'Quick Audit & Growth Consultation',
    category: 'General Outreach',
    body: `Greetings from x.max Agency!\n\nWe analyzed top businesses in {{area}} and prepared a complimentary digital growth & website conversion audit for {{name}}.\n\nWhen would be a good time to share 3 key recommendations to increase your online conversions?\n\nBest,\nx.max Digital Marketing & Creative Agency`,
  },
];

export function WhatsAppTemplatesModal({business, isOpen, onClose}: WhatsAppTemplatesModalProps) {
  const [selectedTemplateId, setSelectedTemplateId] = useState(WHATSAPP_TEMPLATES[0].id);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  if (!isOpen) return null;

  const currentTemplate = WHATSAPP_TEMPLATES.find((t) => t.id === selectedTemplateId) || WHATSAPP_TEMPLATES[0];

  const formatBody = (templateBody: string) => {
    const bizName = business?.name || 'Your Business';
    const areaName = business?.primaryArea || 'Your Area';
    return templateBody.replace(/\{\{name\}\}/g, bizName).replace(/\{\{area\}\}/g, areaName);
  };

  const formattedText = formatBody(currentTemplate.body);

  const handleCopy = () => {
    navigator.clipboard.writeText(formattedText);
    setCopiedId(currentTemplate.id);
    setTimeout(() => setCopiedId(null), 2500);
  };

  const handleOpenWhatsApp = () => {
    const primaryPhone = business?.rawWebsiteField ? '' : ''; // or phone number
    const encoded = encodeURIComponent(formattedText);
    // Find phone number if available
    const phoneNum = business?.address ? '' : ''; // We can grab phone from db or props if passed
    const url = `https://api.whatsapp.com/send?text=${encoded}`;
    window.open(url, '_blank');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fadeIn">
      <div className="relative w-full max-w-2xl bg-[#121212] border border-white/10 rounded-2xl shadow-[0_25px_60px_rgba(0,0,0,0.8)] overflow-hidden text-white font-['Plus_Jakarta_Sans',sans-serif]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-5 border-b border-white/10 bg-[#171717]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#C2410C]/20 border border-[#F97316]/40 flex items-center justify-center text-[#F97316]">
              <MessageSquare className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                WhatsApp Outreach Templates
              </h3>
              <p className="text-xs text-white/60">
                {business ? `Pitching: ${business.name} (${business.primaryArea})` : 'High-End Digital Marketing Pitches'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-white/70 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-6 space-y-6 max-h-[75vh] overflow-y-auto">
          {/* Template Selector Tabs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {WHATSAPP_TEMPLATES.map((t) => (
              <button
                key={t.id}
                onClick={() => setSelectedTemplateId(t.id)}
                className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                  selectedTemplateId === t.id
                    ? 'bg-[#C2410C]/20 border-[#F97316] text-white shadow-[0_0_15px_rgba(249,115,22,0.2)]'
                    : 'bg-[#1A1A1A] border-white/10 text-white/70 hover:border-white/30'
                }`}
              >
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#F97316] mb-1">
                  {t.category}
                </div>
                <div className="text-sm font-bold text-white line-clamp-1">{t.title}</div>
              </button>
            ))}
          </div>

          {/* Message Preview Box */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-white/60">
              <span className="flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#F97316]" /> Live Customized Message Preview
              </span>
              <span>Ready for WhatsApp</span>
            </div>
            <div className="p-4 rounded-xl bg-[#0A0A0A] border border-white/10 text-white/90 text-sm whitespace-pre-line font-mono leading-relaxed select-all">
              {formattedText}
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-white/10 bg-[#171717]">
          <button
            onClick={handleCopy}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white font-semibold text-xs tracking-wider transition-colors cursor-pointer"
          >
            {copiedId === currentTemplate.id ? (
              <>
                <Check className="w-4 h-4 text-green-400" /> Copied to Clipboard!
              </>
            ) : (
              <>
                <Copy className="w-4 h-4" /> Copy Message
              </>
            )}
          </button>

          <button
            onClick={handleOpenWhatsApp}
            className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#C2410C] via-[#EA580C] to-[#F97316] text-white font-bold text-xs tracking-wider shadow-[0_4px_20px_rgba(234,88,12,0.4)] hover:shadow-[0_6px_25px_rgba(234,88,12,0.6)] transition-all cursor-pointer"
          >
            <ExternalLink className="w-4 h-4" /> Open in WhatsApp
          </button>
        </div>
      </div>
    </div>
  );
}
