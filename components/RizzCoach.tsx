import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { CoachMessage, CustomPersona } from '../types';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { canUseNativeCamera } from '../services/nativeCapabilities';
import { Capacitor } from '@capacitor/core';
import { useToast } from '../context/ToastContext';
import { supabase } from '../services/supabaseClient';

// Inject keyframe styles once at module load — avoids re-comparing the CSS string on every keystroke
if (typeof document !== 'undefined') {
    const STYLE_ID = 'rizz-coach-keyframes';
    if (!document.getElementById(STYLE_ID)) {
        const el = document.createElement('style');
        el.id = STYLE_ID;
        el.textContent = [
            '@keyframes coachBounce { 0%, 80%, 100% { transform: translateY(0); opacity: 0.5; } 40% { transform: translateY(-6px); opacity: 1; } }',
            '@keyframes coachAurora { 0% { transform: translate(-10%, -10%) scale(1); } 50% { transform: translate(5%, 8%) scale(1.08); } 100% { transform: translate(-10%, -10%) scale(1); } }',
            '@keyframes coachPulseRing { 0% { transform: scale(1); opacity: 0.6; } 100% { transform: scale(1.8); opacity: 0; } }',
            '@keyframes coachSlideIn { from { opacity: 0; transform: translateY(48px); } to { opacity: 1; transform: translateY(0); } }',
            '@keyframes coachMsgIn { from { opacity: 0; transform: translateY(16px) scale(0.95); } to { opacity: 1; transform: translateY(0) scale(1); } }',
            '@keyframes coachEntrance { from { opacity: 0; transform: scale(0.9) translateY(10px); } to { opacity: 1; transform: scale(1) translateY(0); } }',
            '@keyframes coachStaggerIn { from { opacity: 0; transform: translateY(20px); } to { opacity: 1; transform: translateY(0); } }',
            'div::-webkit-scrollbar { display: none; }',
        ].join(' ');
        document.head.appendChild(el);
    }
}

interface RizzCoachProps {
    isOpen: boolean;
    onClose: () => void;
    userId: string;
    credits: number;
    onUpdateCredits: (newAmountOrUpdater: number | ((prev: number) => number)) => void;
    isPremium: boolean;
    onGoPremium?: () => void;
    onCreditsExhausted?: (requiredCredits?: 1 | 2) => void;
    onGenerationStarted?: () => void;
    onGenerationCompleted?: (userId: string) => void;
    onOpenWebMenu?: () => void;
    onLoginRequired?: () => void;
    shadowNotes: string;
    onUpdateShadowNotes: (notes: string) => void;
    customPersonas?: CustomPersona[];
    onAddPersona: () => void;
    onEditPersona: (persona: CustomPersona) => void;
}

const INITIAL_MESSAGE: CoachMessage = {
    role: 'assistant',
    content: "I'm Rizz AI. Tell me what's happening or show me the chat. I'll decode the vibe and give you the perfect move.",
    timestamp: new Date().toISOString()
};

const PHOTO_ATTACHMENT_NOTE = '[Photo attached]';

const normalizeStoredCoachMessages = (raw: unknown): CoachMessage[] => {
    if (!Array.isArray(raw)) return [INITIAL_MESSAGE];

    const normalized = raw
        .map((item): CoachMessage | null => {
            if (!item || typeof item !== 'object') return null;

            const msg = item as Partial<CoachMessage>;
            if ((msg.role !== 'user' && msg.role !== 'assistant') || typeof msg.content !== 'string') {
                return null;
            }

            const hadPersistedPhoto = msg.image === '[Photo]';
            const hasInlinePhotoNote = msg.content.includes(PHOTO_ATTACHMENT_NOTE);
            const normalizedContent = hadPersistedPhoto && !hasInlinePhotoNote
                ? `${msg.content}\n${PHOTO_ATTACHMENT_NOTE}`
                : msg.content;

            return {
                role: msg.role,
                content: normalizedContent,
                image: typeof msg.image === 'string' && msg.image.startsWith('data:image/') ? msg.image : null,
                systemContext: typeof msg.systemContext === 'string' ? msg.systemContext : null,
                timestamp: typeof msg.timestamp === 'string' ? msg.timestamp : new Date().toISOString(),
            };
        })
        .filter((msg): msg is CoachMessage => msg !== null);

    return normalized.length > 0 ? normalized : [INITIAL_MESSAGE];
};

// SVG icon components for each persona (no emojis)
const WingmanIcon = () => (
    <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" width="16" height="16">
        <path d="M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zm4.24 16L12 15.45 7.77 18l1.12-4.81-3.73-3.23 4.92-.42L12 5l1.92 4.53 4.92.42-3.73 3.23L16.23 18z" fill="white" fillOpacity="0.8" />
    </svg>
);
const BestieIcon = () => (
    <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" width="16" height="16">
        <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" stroke="white" strokeWidth="1.8" fill="rgba(255,255,255,0.15)" />
    </svg>
);
const RoastIcon = () => (
    <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" width="16" height="16">
        {/* Left Wing */}
        <path d="M10 18s-4-4-6-10c0 0 3 0 5 4 0 0-2-3-2-6 0 0 4 2 5 7v5z" fill="white" fillOpacity="0.8" />
        {/* Right Wing */}
        <path d="M14 18s4-4 6-10c0 0-3 0-5 4 0 0 2-3 2-6 0 0-4 2-5 7v5z" fill="white" fillOpacity="0.8" />
    </svg>
);
const ChaoticIcon = () => (
    <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" width="16" height="16">
        <path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" stroke="white" strokeWidth="1.8" strokeLinejoin="round" fill="rgba(255,255,255,0.15)" />
    </svg>
);
const DefaultIcon = () => (
    <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" width="18" height="18">
        <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 3c1.66 0 3 1.34 3 3s-1.34 3-3 3-3-1.34-3-3 1.34-3 3-3zm0 14.2c-2.5 0-4.71-1.28-6-3.22.03-1.99 4-3.08 6-3.08 1.99 0 5.97 1.09 6 3.08-1.29 1.94-3.5 3.22-6 3.22z" fill="white" fillOpacity="0.9" />
        <path d="M12 11c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2z" fill="#050505" />
    </svg>
);
const CrownIcon = () => (
    <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" width="14" height="14">
        <path d="M3 17l2-8 4.5 4L12 5l2.5 8L19 9l2 8H3z" stroke="#facc15" strokeWidth="1.8" strokeLinejoin="round" fill="rgba(250,204,21,0.2)" />
    </svg>
);
const LockIcon = () => (
    <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" width="12" height="12">
        <rect x="5" y="11" width="14" height="10" rx="2" stroke="rgba(255,255,255,0.5)" strokeWidth="1.8" />
        <path d="M8 11V7a4 4 0 018 0v4" stroke="rgba(255,255,255,0.5)" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
);

const COACH_VIBES = [
    {
        label: "Elite Wingman", isPro: false,
        icon: <WingmanIcon />,
        welcome: "Yo! Senior Wingman here. I'm not just hype — I'm tactical. Show me the chat, let's secure this win.",
        colors: { primary: '#FF0080', secondary: '#7928CA', background: 'rgba(255,0,128,0.13)', glow: 'rgba(255,0,128,0.3)' }
    },
    {
        label: "Bestie", isPro: false,
        icon: <BestieIcon />,
        welcome: "Hey! Your Bestie is here to read the room. I'll tell you exactly what they're thinking.",
        colors: { primary: '#Ec4899', secondary: '#8B5CF6', background: 'rgba(236,72,153,0.13)', glow: 'rgba(236,72,153,0.3)' }
    },
    {
        label: "Roast Master", isPro: true,
        icon: <RoastIcon />,
        welcome: "I'm here. Say something interesting or show me a text that needs a reality check. Don't be boring.",
        colors: { primary: '#F97316', secondary: '#EF4444', background: 'rgba(249,115,22,0.13)', glow: 'rgba(249,115,22,0.3)' }
    },
    {
        label: "Chaotic", isPro: true,
        icon: <ChaoticIcon />,
        welcome: "The Chaotic one has entered the chat. Tell me something wild or let's find a way to shake things up.",
        colors: { primary: '#A855F7', secondary: '#22C55E', background: 'rgba(168,85,247,0.13)', glow: 'rgba(168,85,247,0.3)' }
    }
];

const MAX_STORED_MESSAGES = 50; // cap to avoid localStorage bloat
const IS_NATIVE_COACH = Capacitor.isNativePlatform();
const HAS_CONTENT_SIZING = typeof CSS !== 'undefined' && CSS.supports('field-sizing', 'content');

const TypingIndicator = React.memo(({ icon, colors }: { icon?: React.ReactNode, colors?: any }) => (
    <div className="coach-typing-indicator" style={{ display: 'flex', justifyContent: 'flex-start', animation: IS_NATIVE_COACH ? 'none' : 'coachEntrance 0.35s cubic-bezier(0.34, 1.56, 0.64, 1) both' }}>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: '0.5rem' }}>
            <div style={{
                width: '28px', height: '28px', borderRadius: '50%', flexShrink: 0,
                background: `linear-gradient(135deg, ${colors?.primary || '#FF0080'}, ${colors?.secondary || '#7928CA'})`,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                boxShadow: `0 2px 10px ${colors?.glow || 'rgba(0,0,0,0.3)'}`
            }}>
                <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{icon || <DefaultIcon />}</span>
            </div>
            <div style={{
                padding: '1rem 1.25rem', borderRadius: '1.5rem 1.5rem 1.5rem 4px',
                background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)',
                backdropFilter: IS_NATIVE_COACH ? 'none' : 'blur(10px)', WebkitBackdropFilter: IS_NATIVE_COACH ? 'none' : 'blur(10px)'
            }}>
                <div style={{ display: 'flex', gap: '6px', alignItems: 'center', height: '16px' }}>
                    {[0, 1, 2].map(i => (
                        <span key={i} style={{
                            display: 'block', width: '6px', height: '6px', borderRadius: '50%',
                            background: colors?.primary || '#fb7185', animation: `coachBounce 1.2s ease-in-out ${i * 0.2}s infinite`
                        }} />
                    ))}
                </div>
            </div>
        </div>
    </div>
));

interface MsgProps { msg: CoachMessage; onReport: (content: string) => void; icon?: React.ReactNode; colors?: any; }
const MessageBubble = React.memo(({ msg, onReport, icon, colors }: MsgProps) => {
    const isUser = msg.role === 'user';
    const [isHovered, setIsHovered] = useState(false);

    return (
        <div
            className="coach-message-bubble"
            onMouseEnter={IS_NATIVE_COACH ? undefined : () => setIsHovered(true)}
            onMouseLeave={IS_NATIVE_COACH ? undefined : () => setIsHovered(false)}
            style={{
                display: 'flex', alignItems: 'flex-end', gap: '0.5rem',
                justifyContent: isUser ? 'flex-end' : 'flex-start',
                animation: IS_NATIVE_COACH ? 'none' : 'coachEntrance 0.35s cubic-bezier(0.34, 1.56, 0.64, 1) both',
                position: 'relative',
                // Avoid retaining a separate GPU layer for every history bubble on Android.
                transform: IS_NATIVE_COACH ? 'none' : 'translateZ(0)',
            }}
        >
            {!isUser && (
                <div style={{
                    width: '28px', height: '28px', borderRadius: '50%', flexShrink: 0,
                    background: `linear-gradient(135deg, ${colors?.primary || '#FF0080'}, ${colors?.secondary || '#7928CA'})`,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    boxShadow: `0 2px 10px ${colors?.glow || 'rgba(0,0,0,0.3)'}`
                }}>
                    <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{icon || <DefaultIcon />}</span>
                </div>
            )}

            <div style={{
                maxWidth: '78%', padding: '0.875rem 1.25rem', fontSize: '15px',
                lineHeight: 1.65, fontWeight: 500, whiteSpace: 'pre-wrap',
                borderRadius: isUser ? '1.5rem 1.5rem 4px 1.5rem' : '1.5rem 1.5rem 1.5rem 4px',
                color: 'white',
                position: 'relative',
                backdropFilter: !IS_NATIVE_COACH && !isUser ? 'blur(12px)' : 'none',
                WebkitBackdropFilter: !IS_NATIVE_COACH && !isUser ? 'blur(12px)' : 'none',
                ...(isUser
                    ? { background: `linear-gradient(135deg, ${colors?.primary || '#FF0080'} 0%, ${colors?.secondary || '#7928CA'} 100%)`, boxShadow: IS_NATIVE_COACH ? 'none' : `0 4px 24px ${colors?.glow || 'rgba(255,0,128,0.25)'}` }
                    : { background: IS_NATIVE_COACH ? '#141414' : 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)', boxShadow: IS_NATIVE_COACH ? 'none' : '0 4px 15px rgba(0,0,0,0.1)' }
                )
            }}>
                {msg.content}

                {/* Report Action */}
                <button
                    onClick={(e) => { e.stopPropagation(); onReport(msg.content); }}
                    style={{
                        position: 'absolute',
                        bottom: '-4px',
                        [isUser ? 'left' : 'right']: '-8px',
                        background: '#1a1a1a',
                        border: '1px solid rgba(255,255,255,0.1)',
                        borderRadius: '50%',
                        width: '24px',
                        height: '24px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                        opacity: isHovered ? 1 : 0.25, // Subtly visible for mobile discovery
                        transform: isHovered ? 'scale(1)' : 'scale(0.85)',
                        transition: 'all 0.2s cubic-bezier(0.16,1,0.3,1)',
                        zIndex: 10,
                        boxShadow: '0 4px 12px rgba(0,0,0,0.5)'
                    }}
                    title="Report message"
                >
                    <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"></path>
                        <line x1="4" y1="22" x2="4" y2="15"></line>
                    </svg>
                </button>
            </div>
        </div>
    );
});

const AuroraBackground = React.memo(({ colors }: { colors: any }) => (
    <div aria-hidden className="coach-aurora-background" style={{ position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none', zIndex: 0 }}>
        <div style={{
            position: 'absolute', width: '70%', height: '70%', top: '-15%', left: '-15%', borderRadius: '50%',
            background: `radial-gradient(circle, ${colors.background} 0%, transparent 70%)`,
            filter: 'blur(45px)', animation: 'coachAurora 18s ease-in-out infinite',
            willChange: 'transform', transition: 'background 1.5s ease-in-out',
            transform: 'translateZ(0)',
            backfaceVisibility: 'hidden'
        }} />
        <div style={{
            position: 'absolute', width: '60%', height: '60%', bottom: '10%', right: '-10%', borderRadius: '50%',
            background: `radial-gradient(circle, ${colors.secondary}14 0%, transparent 70%)`,
            filter: 'blur(45px)', animation: 'coachAurora 22s ease-in-out 5s infinite reverse',
            willChange: 'transform', transition: 'background 1.5s ease-in-out',
            transform: 'translateZ(0)',
            backfaceVisibility: 'hidden'
        }} />
    </div>
));

const RizzCoach: React.FC<RizzCoachProps> = ({ isOpen, onClose, userId, credits, onUpdateCredits, isPremium, onGoPremium, onCreditsExhausted, onGenerationStarted, onGenerationCompleted, onOpenWebMenu, onLoginRequired, shadowNotes, onUpdateShadowNotes, customPersonas = [], onAddPersona, onEditPersona }) => {
    const { showToast } = useToast();

    // Dynamically scoped keys to prevent cross-account pollution on shared devices
    const COACH_STORAGE_KEY = `rizz_coach_messages_v2_${userId}`;
    const SHADOW_NOTES_KEY = `rizz_coach_shadow_notes_${userId}`;

    const [messages, setMessages] = useState<CoachMessage[]>(() => {
        try {
            const stored = localStorage.getItem(COACH_STORAGE_KEY);
            if (stored) {
                return normalizeStoredCoachMessages(JSON.parse(stored));
            }
        } catch { }
        return [INITIAL_MESSAGE];
    });
    // messages are already initialized from local storage in useState below
    // Uncontrolled textarea: only track empty vs non-empty to avoid re-rendering on every keystroke
    const [hasContent, setHasContent] = useState(false);
    const [image, setImage] = useState<string | null>(null);
    const [selectedVibe, setSelectedVibe] = useState<string | null>("Elite Wingman");
    const [showVibeDropdown, setShowVibeDropdown] = useState(false);
    const [loading, setLoading] = useState(false);
    const scrollRef = useRef<HTMLDivElement>(null);
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const isFirstMount = useRef(true);
    const inputResizeFrame = useRef<number | null>(null);

    useEffect(() => () => {
        if (inputResizeFrame.current !== null) cancelAnimationFrame(inputResizeFrame.current);
    }, []);

    const handleReportMessage = useCallback(async (content: string) => {
        try {
            if (!supabase) {
                throw new Error('Supabase is unavailable.');
            }
            const { error } = await supabase.from('reports').insert([
                { user_id: userId === 'guest_user' ? null : userId, content, type: 'message_report' }
            ]);
            if (error) {
                throw error;
            }
            showToast("Report received! We'll review this.", 'success');
        } catch (e) {
            console.error("Failed to report message", e);
            showToast("Failed to send report.", 'error');
        }
    }, [showToast, userId]);

    useEffect(() => {
        if (scrollRef.current) {
            const behavior = IS_NATIVE_COACH || isFirstMount.current ? 'auto' : 'smooth';
            // Wrap in requestAnimationFrame for smoother sync with browser paint cycles
            const requestScroll = () => {
                if (scrollRef.current) {
                    scrollRef.current.scrollTo({ top: scrollRef.current.scrollHeight, behavior });
                }
            };
            const frame = requestAnimationFrame(requestScroll);

            if (isFirstMount.current && messages.length > 0) {
                isFirstMount.current = false;
            }
            return () => cancelAnimationFrame(frame);
        }
    }, [messages, loading]);

    // Persist coach history in localStorage whenever messages change (images stripped to save space)
    useEffect(() => {
        const timer = window.setTimeout(() => {
            try {
                const toStore = messages.slice(-MAX_STORED_MESSAGES).map(m => ({
                    ...m,
                    content: m.image && !m.content.includes(PHOTO_ATTACHMENT_NOTE)
                        ? `${m.content}\n${PHOTO_ATTACHMENT_NOTE}`
                        : m.content,
                    image: null,
                }));
                localStorage.setItem(COACH_STORAGE_KEY, JSON.stringify(toStore));
            } catch { } // Fail silently if quota is exceeded
        }, 150);

        return () => window.clearTimeout(timer);
    }, [messages, COACH_STORAGE_KEY]);

    const handleInputChange = useCallback((e: React.ChangeEvent<HTMLTextAreaElement>) => {
        const ta = e.target;
        // Older WebViews need a fallback. Coalesce bursts into one measurement
        // per frame rather than forcing synchronous layout during each input event.
        if (!HAS_CONTENT_SIZING && inputResizeFrame.current === null) {
            inputResizeFrame.current = requestAnimationFrame(() => {
                inputResizeFrame.current = null;
                ta.style.height = 'auto';
                ta.style.height = Math.min(ta.scrollHeight, 128) + 'px';
            });
        }
        // Only flip React state when empty↔non-empty — prevents re-render on every typed character
        const nowHasContent = ta.value.trim().length > 0;
        setHasContent(prev => prev === nowHasContent ? prev : nowHasContent);
    }, []);

    const handleSend = useCallback(async () => {
        const trimmed = textareaRef.current?.value.trim() || '';
        if ((!trimmed && !image) || loading) return;

        const cost: 1 | 2 = image ? 2 : 1;
        if (!isPremium && credits < cost) {
            onClose();
            setTimeout(() => onCreditsExhausted ? onCreditsExhausted(cost) : onGoPremium && onGoPremium(), 300);
            return;
        }

        const userMsg: CoachMessage = {
            role: 'user',
            content: trimmed || "Analyze this.",
            image: image,
            timestamp: new Date().toISOString()
        };

        // Capture image status BEFORE clearing state (used for credit cost below)
        const hadImage = !!image;

        const next = [...messages, userMsg];
        setMessages(next);
        if (Capacitor.getPlatform() === 'android' && !isPremium) {
            textareaRef.current?.blur();
            onGenerationStarted?.();
        }
        if (textareaRef.current) textareaRef.current.value = '';
        setHasContent(false);
        setImage(null);
        if (textareaRef.current) textareaRef.current.style.height = 'auto';
        setLoading(true);

        try {
            const customInstruction = selectedVibe?.startsWith('custom:') ? customPersonas?.find(p => p.id === selectedVibe.split(':')[1])?.instruction : undefined;
            const { generateCoachAdvice } = await import('../services/rizzService');
            const response = await generateCoachAdvice(next, shadowNotes, selectedVibe || undefined, customInstruction);
            // Persist updated intel dossier if the AI tacked one on
            if (response.updatedNotes && response.updatedNotes !== shadowNotes) {
                onUpdateShadowNotes(response.updatedNotes);
            }
            setMessages(prev => [...prev, {
                role: 'assistant', content: response.reply, timestamp: new Date().toISOString()
            }]);

            // Image costs 2 credits, text costs 1
            const responseCost: 1 | 2 = hadImage ? 2 : 1;
            if (!isPremium) onUpdateCredits((prev) => prev - responseCost);
            if (!response.failed || Capacitor.isNativePlatform()) onGenerationCompleted?.(userId);
        } catch (err: any) {
            console.error('Coach error:', err);
            if (err.message === 'LOGIN_REQUIRED') {
                if (onLoginRequired) onLoginRequired();
                return;
            }
            if (err.message === 'INSUFFICIENT_CREDITS') {
                onClose();
                setTimeout(() => onCreditsExhausted ? onCreditsExhausted(cost) : onGoPremium && onGoPremium(), 300);
                return;
            }
            if (
                err.message === 'PROFILE_NOT_FOUND' ||
                err.message === 'PROFILE_BOOTSTRAP_FAILED' ||
                err.message === 'SUPABASE_BACKEND_UNAVAILABLE' ||
                err.message === 'CREDIT_DEDUCTION_FAILED'
            ) {
                showToast('Account sync is temporarily unavailable. Try again in a moment.', 'error');
                return;
            }
            setMessages(prev => [...prev, {
                role: 'assistant', content: "Got a connection issue. Try again in a second. 🔁",
                timestamp: new Date().toISOString()
            }]);
        } finally {
            setLoading(false);
        }
    }, [image, loading, isPremium, credits, messages, shadowNotes, onUpdateCredits, onUpdateShadowNotes, showToast, selectedVibe, customPersonas, onClose, onGoPremium, onCreditsExhausted, onGenerationStarted, onGenerationCompleted, onLoginRequired, userId]);

    const handleImageUpload = useCallback(async () => {
        if (!canUseNativeCamera()) {
            fileInputRef.current?.click();
            return;
        }

        try {
            const photo = await Camera.getPhoto({
                quality: 80,
                allowEditing: false,
                resultType: CameraResultType.DataUrl,
                source: CameraSource.Prompt
            });

            if (photo.dataUrl) {
                setImage(photo.dataUrl);
            }
        } catch (e: any) {
            if (e.message !== 'User cancelled photos app') {
                console.error('Camera Error:', e);
            }
        }
    }, []);

    const handleFileInput = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) {
            if (file.size > 5 * 1024 * 1024) return; // 5MB limit
            const reader = new FileReader();
            reader.onloadend = () => setImage(reader.result as string);
            reader.readAsDataURL(file);
        }
    }, []);

    const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); }
    }, [handleSend]);

    const handleClearChat = useCallback(() => {
        try { localStorage.removeItem(COACH_STORAGE_KEY); } catch { }
        try { localStorage.removeItem(SHADOW_NOTES_KEY); } catch { }

        const defaultVibe = COACH_VIBES.find(v => v.label === "Elite Wingman");
        setMessages([{
            role: 'assistant',
            content: defaultVibe?.welcome || INITIAL_MESSAGE.content,
            timestamp: new Date().toISOString()
        }]);
        onUpdateShadowNotes('');
        setHasContent(false);
        setSelectedVibe("Elite Wingman");
        if (textareaRef.current) { textareaRef.current.value = ''; textareaRef.current.style.height = 'auto'; }
    }, [onUpdateShadowNotes, COACH_STORAGE_KEY, SHADOW_NOTES_KEY]);

    const handleVibeClick = useCallback((vibe: { label: string, isPro: boolean }) => {
        if (vibe.isPro && !isPremium) {
            showToast(`'${vibe.label}' is a Pro vibe!`, 'error');
            onClose(); // Close coach
            setTimeout(() => onGoPremium && onGoPremium(), 300); // Trigger premium modal after transition
            return;
        }
        setSelectedVibe(vibe.label);
    }, [isPremium, onClose, onGoPremium, showToast]);

    const canSend = useMemo(() => (hasContent || image !== null) && !loading, [hasContent, image, loading]);

    const currentTheme = useMemo(() => {
        let defaultTheme = COACH_VIBES.find(v => v.label === selectedVibe);
        if (defaultTheme) return defaultTheme;

        // If it's a custom persona like 'custom:123'
        if (selectedVibe?.startsWith('custom:')) {
            const personaName = customPersonas.find(p => p.id === selectedVibe.split(':')[1])?.name || 'Custom Persona';
            return {
                label: personaName,
                isPro: false,
                icon: <DefaultIcon />, // Reusing default icon for custom personas
                welcome: "I'm ready. Let's do this.",
                colors: { primary: '#FF0080', secondary: '#7928CA', background: 'rgba(255,0,128,0.13)', glow: 'rgba(255,0,128,0.3)' }
            };
        }

        return COACH_VIBES[0];
    }, [selectedVibe, customPersonas]);

    if (!isOpen) return null;

    return (
        <>
            <div style={{
                // The native screen already lives inside a fixed app shell. Using an
                // absolute child avoids the nested fixed/100dvh layout bug in some
                // Android WebViews while keeping the browser screen viewport-owned.
                position: IS_NATIVE_COACH ? 'absolute' : 'fixed', inset: 0,
                display: 'flex', flexDirection: 'column',
                height: IS_NATIVE_COACH ? '100%' : '100dvh',
                width: '100%', minHeight: 0, maxHeight: '100%', overflow: 'hidden',
                background: '#050505', zIndex: 100, isolation: 'isolate',
            }} className={`app-surface coach-screen${IS_NATIVE_COACH ? ' native-coach-screen' : ''}`}>
                {!IS_NATIVE_COACH && <AuroraBackground colors={currentTheme.colors} />}

                {/* Header */}
                <div className="coach-header" style={{
                    flexShrink: 0, position: 'relative', zIndex: 10,
                    paddingTop: 'calc(env(safe-area-inset-top, 0px) + 0.75rem)',
                    background: 'rgba(5,5,5,0.75)', backdropFilter: 'blur(20px)', WebkitBackdropFilter: 'blur(20px)',
                    animation: IS_NATIVE_COACH ? 'none' : 'coachStaggerIn 0.5s cubic-bezier(0.16, 1, 0.3, 1) both',
                    willChange: IS_NATIVE_COACH ? 'auto' : 'transform, opacity',
                }}>
                    <div className="coach-header-inner" style={{ display: 'flex', alignItems: 'center', gap: 'clamp(0.5rem, 3vw, 1rem)', width: '100%', maxWidth: '672px', margin: '0 auto', padding: '0 1rem', boxSizing: 'border-box' }}>
                        {/* Back */}
                        <button className="coach-back-button" onClick={onClose} aria-label="Go back"
                            style={{
                                width: '36px', height: '36px', borderRadius: '50%', border: '1px solid rgba(255,255,255,0.1)',
                                background: 'rgba(255,255,255,0.06)', display: 'flex', alignItems: 'center', justifyContent: 'center',
                                cursor: 'pointer', flexShrink: 0, transition: 'transform 0.15s',
                            }}
                            onMouseEnter={e => (e.currentTarget.style.transform = 'scale(1.05)')}
                            onMouseLeave={e => (e.currentTarget.style.transform = 'scale(1)')}
                        >
                            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="none" viewBox="0 0 24 24" stroke="rgba(255,255,255,0.7)" strokeWidth={2.5}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                            </svg>
                        </button>

                        {onOpenWebMenu && (
                            <button className="coach-menu-button" onClick={onOpenWebMenu} aria-label="Open navigation menu"
                                style={{
                                    width: '36px', height: '36px', borderRadius: '50%', border: '1px solid rgba(255,255,255,0.1)',
                                    background: 'rgba(255,255,255,0.06)', display: 'flex', alignItems: 'center', justifyContent: 'center',
                                    cursor: 'pointer', flexShrink: 0,
                                }}
                            >
                                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="none" viewBox="0 0 24 24" stroke="rgba(255,255,255,0.7)" strokeWidth={2.5}>
                                    <path strokeLinecap="round" d="M4 7h16M4 12h16M4 17h16" />
                                </svg>
                            </button>
                        )}

                        {/* Pulsing avatar */}
                        <div className="coach-avatar" style={{ position: 'relative', flexShrink: 0 }}>
                            <div style={{
                                position: 'absolute', inset: '-4px', borderRadius: '50%',
                                background: `linear-gradient(135deg, ${currentTheme.colors.primary}, ${currentTheme.colors.secondary})`,
                                animation: 'coachPulseRing 2s ease-out infinite',
                            }} />
                            <div style={{
                                position: 'relative', width: '44px', height: '44px', borderRadius: '50%',
                                background: `linear-gradient(135deg, ${currentTheme.colors.primary} 0%, ${currentTheme.colors.secondary} 100%)`,
                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                                boxShadow: `0 4px 20px ${currentTheme.colors.glow}`,
                            }}>
                                <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', transform: 'scale(1.5)' }}>
                                    {COACH_VIBES.find(v => v.label === selectedVibe)?.icon || <DefaultIcon />}
                                </span>
                            </div>
                        </div>

                        {/* Identity & Dropdown */}
                        <div className="coach-identity" style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
                            <div style={{ fontSize: '15px', fontWeight: 900, color: 'white', letterSpacing: '-0.02em', lineHeight: 1 }}>Rizz AI</div>
                            <button
                                onClick={() => setShowVibeDropdown(!showVibeDropdown)}
                                style={{
                                    display: 'flex', alignItems: 'center', gap: '4px', marginTop: '4px',
                                    padding: '3px 9px', borderRadius: '10px',
                                    background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.15)',
                                    cursor: 'pointer', transition: 'background 0.2s', width: 'fit-content',
                                    maxWidth: '130px' // Prevent overlap on smaller screens
                                }}
                                onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,255,255,0.12)'}
                                onMouseLeave={e => e.currentTarget.style.background = 'rgba(255,255,255,0.08)'}
                            >
                                <span style={{
                                    fontSize: '10.5px', color: 'rgba(255,255,255,0.9)', fontWeight: 700,
                                    whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                                    flex: 1
                                }}>
                                    {`Expert: ${currentTheme.label || 'Elite Wingman'}`}
                                </span>
                                <svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3} style={{ opacity: 0.7, flexShrink: 0 }}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                                </svg>
                            </button>
                        </div>

                        {/* Credits / Premium pill */}
                        {!isPremium ? (
                            <div
                                onClick={() => showToast("Credits reset to 5 daily. Extra ad credits do not stack.", "info")}
                                style={{
                                    flexShrink: 0, display: 'flex', alignItems: 'center', gap: '6px',
                                    padding: '6px 12px', borderRadius: '999px', fontSize: '12px', fontWeight: 700,
                                    background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)',
                                    cursor: 'pointer'
                                }}
                            >
                                <svg viewBox="0 0 24 24" fill="none" width="12" height="12"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" fill="#facc15" /></svg>
                                <span style={{ color: 'rgba(255,255,255,0.7)' }}>{credits}</span>
                            </div>
                        ) : (
                            <div style={{
                                flexShrink: 0, display: 'flex', alignItems: 'center', gap: '4px',
                                padding: '6px 12px', borderRadius: '999px', fontSize: '12px', fontWeight: 700,
                                background: 'rgba(234,179,8,0.1)', border: '1px solid rgba(234,179,8,0.25)'
                            }}>
                                <CrownIcon />
                                <span style={{ color: '#facc15' }}>VIP</span>
                            </div>
                        )}
                        {/* Clear chat — shown when history exists */}
                        {messages.length > 1 && (
                            <button
                                onClick={handleClearChat}
                                aria-label="Clear chat history"
                                style={{
                                    flexShrink: 0, width: '32px', height: '32px', borderRadius: '50%',
                                    border: '1px solid rgba(255,255,255,0.08)', background: 'rgba(255,255,255,0.04)',
                                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                                    cursor: 'pointer', opacity: 0.5, transition: 'opacity 0.2s', padding: 0,
                                }}
                                onMouseEnter={e => (e.currentTarget.style.opacity = '1')}
                                onMouseLeave={e => (e.currentTarget.style.opacity = '0.5')}
                            >
                                <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="none" viewBox="0 0 24 24" stroke="rgba(255,255,255,0.65)" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                </svg>
                            </button>
                        )}
                    </div>
                </div>

                {/* Vibe Dropdown Menu */}
                {showVibeDropdown && (
                    <div style={{
                        position: 'absolute', top: 'calc(env(safe-area-inset-top) + 80px)',
                        left: 0, right: 0, margin: '0 auto',
                        background: 'rgba(20,20,20,0.98)', backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)',
                        border: '1px solid rgba(255,255,255,0.12)', borderRadius: '16px', padding: '8px',
                        display: 'flex', flexDirection: 'column', gap: '4px', zIndex: 100, width: '220px',
                        boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
                        animation: 'coachMsgIn 0.2s cubic-bezier(0.16,1,0.3,1)',
                        willChange: 'transform, opacity'
                    }}>
                        {COACH_VIBES.map((vibe) => (
                            <button
                                key={vibe.label}
                                onClick={() => {
                                    handleVibeClick({ label: vibe.label, isPro: vibe.isPro });
                                    if (!vibe.isPro || isPremium) setShowVibeDropdown(false);
                                }}
                                style={{
                                    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                                    textAlign: 'left', padding: '10px 12px', background: selectedVibe === vibe.label ? 'rgba(255,0,128,0.15)' : 'transparent',
                                    border: 'none', borderRadius: '10px', color: selectedVibe === vibe.label ? '#FF0080' : 'rgba(255,255,255,0.8)',
                                    fontSize: '14px', fontWeight: selectedVibe === vibe.label ? 700 : 500, cursor: 'pointer'
                                }}
                            >
                                <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '20px', height: '20px', borderRadius: '6px', background: 'rgba(255,255,255,0.08)' }}>{vibe.icon}</span>
                                    {vibe.label}
                                </span>
                                {vibe.isPro && !isPremium && <LockIcon />}
                                {vibe.isPro && isPremium && selectedVibe !== vibe.label && <CrownIcon />}
                            </button>
                        ))}
                        {customPersonas.map((persona) => (
                            <button
                                key={`custom:${persona.id}`}
                                onClick={() => {
                                    handleVibeClick({ label: `custom:${persona.id}`, isPro: false });
                                    setShowVibeDropdown(false);
                                }}
                                style={{
                                    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                                    textAlign: 'left', padding: '10px 12px', background: selectedVibe === `custom:${persona.id}` ? 'rgba(255,0,128,0.15)' : 'transparent',
                                    border: 'none', borderRadius: '10px', color: selectedVibe === `custom:${persona.id}` ? '#FF0080' : 'rgba(255,255,255,0.8)',
                                    fontSize: '14px', fontWeight: selectedVibe === `custom:${persona.id}` ? 700 : 500, cursor: 'pointer'
                                }}
                            >
                                <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '20px', height: '20px', borderRadius: '6px', background: 'rgba(255,255,255,0.08)' }}>👤</span>
                                    {persona.name}
                                </span>
                                <span onClick={(e) => { e.stopPropagation(); onEditPersona(persona); setShowVibeDropdown(false); }} style={{ opacity: 0.5, padding: '4px' }}>✏️</span>
                            </button>
                        ))}
                        <button
                            onClick={() => { onAddPersona(); setShowVibeDropdown(false); }}
                            style={{
                                display: 'flex', alignItems: 'center', gap: '8px',
                                textAlign: 'left', padding: '10px 12px', background: 'transparent',
                                border: '1px dashed rgba(255,255,255,0.1)', borderRadius: '10px', color: 'rgba(255,255,255,0.5)',
                                fontSize: '13px', fontWeight: 600, cursor: 'pointer', marginTop: '4px'
                            }}
                        >
                            <span>+ Persona</span>
                            {(!isPremium && customPersonas.length === 0) && <span style={{ fontSize: '10px', color: '#facc15' }}>(Free)</span>}
                            {(!isPremium && customPersonas.length >= 1) && <span style={{ fontSize: '10px' }}>🔒</span>}
                        </button>
                    </div>
                )}

                {/* Backdrop handler to close dropdown */}
                {showVibeDropdown && (
                    <div onClick={() => setShowVibeDropdown(false)} style={{ position: 'absolute', inset: 0, zIndex: 90 }} />
                )}

                {/* Messages */}
                <div ref={scrollRef} className="coach-messages" style={{
                    flex: '1 1 auto', minHeight: 0, minWidth: 0, overflowY: 'auto', position: 'relative', zIndex: 10, padding: '1rem 1rem 0',
                    animation: IS_NATIVE_COACH ? 'none' : 'coachStaggerIn 0.5s cubic-bezier(0.16, 1, 0.3, 1) 0.1s both',
                    willChange: IS_NATIVE_COACH ? 'auto' : 'transform, opacity',
                }}>
                    <div className="coach-messages-inner" style={{ display: 'flex', flexDirection: 'column', gap: '0.875rem', width: '100%', maxWidth: '672px', margin: '0 auto', paddingBottom: '0.5rem' }}>
                        {messages.map((msg, i) => (
                            <MessageBubble
                                key={i}
                                msg={msg}
                                onReport={handleReportMessage}
                                icon={currentTheme.icon}
                                colors={currentTheme.colors}
                            />
                        ))}
                        {loading && <TypingIndicator icon={currentTheme.icon} colors={currentTheme.colors} />}
                    </div>
                </div>

                {/* Input Container Wrapper */}
                <div className="coach-composer" style={{
                    flexShrink: 0, position: 'relative', zIndex: 10,
                    padding: '0 0 max(env(safe-area-inset-bottom, 0px), 8px)',
                    borderTop: '1px solid rgba(255,255,255,0.06)',
                    animation: IS_NATIVE_COACH ? 'none' : 'coachStaggerIn 0.5s cubic-bezier(0.16, 1, 0.3, 1) 0.2s both',
                    willChange: IS_NATIVE_COACH ? 'auto' : 'transform, opacity',
                }}>

                    {/* Quick-Tap Prompts */}
                    {messages.length === 1 && !loading && !image && (
                        <div style={{
                            padding: '10px 16px 8px', display: 'flex', gap: '8px', overflowX: 'auto', maxWidth: '672px', margin: '0 auto',
                            WebkitOverflowScrolling: 'touch', scrollbarWidth: 'none', msOverflowStyle: 'none',
                            animation: 'coachEntrance 0.5s ease-out'
                        }}>
                            {[
                                { text: "She left me on read 📵", icon: "📵" },
                                { text: "She's going cold 🥶", icon: "🥶" },
                                { text: "Help me ask her out 🍷", icon: "🍷" }
                            ].map((prompt, i) => (
                                <button
                                    key={i}
                                    onClick={() => {
                                        if (textareaRef.current) {
                                            textareaRef.current.value = prompt.text;
                                            textareaRef.current.style.height = 'auto';
                                            textareaRef.current.style.height = Math.min(textareaRef.current.scrollHeight, 128) + 'px';
                                            textareaRef.current.focus();
                                        }
                                        setHasContent(true);
                                    }}
                                    style={{
                                        whiteSpace: 'nowrap', padding: '10px 16px', background: 'rgba(255,255,255,0.05)',
                                        border: '1px solid rgba(255,255,255,0.1)', borderRadius: '24px',
                                        color: 'rgba(255,255,255,0.9)', fontSize: '13.5px', fontWeight: 600,
                                        cursor: 'pointer', transition: 'all 0.2s', flexShrink: 0
                                    }}
                                >
                                    {prompt.text}
                                </button>
                            ))}
                        </div>
                    )}

                    {/* Image Preview Area */}
                    {image && (
                        <div style={{ padding: '12px 20px 0', display: 'flex' }}>
                            <div style={{ position: 'relative', display: 'inline-block' }}>
                                <img src={image} alt="Upload preview" style={{ height: '70px', borderRadius: '12px', border: '1px solid rgba(255,255,255,0.2)', objectFit: 'cover' }} />
                                <button
                                    onClick={() => setImage(null)}
                                    style={{
                                        position: 'absolute', top: '-8px', right: '-8px', width: '24px', height: '24px',
                                        background: 'rgba(0,0,0,0.8)', border: '1px solid rgba(255,255,255,0.2)', padding: 0,
                                        borderRadius: '50%', color: 'white', fontSize: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center',
                                        cursor: 'pointer'
                                    }}
                                >✕</button>
                            </div>
                        </div>
                    )}

                    {/* Input Area */}
                    <div style={{ padding: '0px 16px 6px' }}>
                        <div style={{
                            display: 'flex', alignItems: 'flex-end', gap: '8px', maxWidth: '672px', margin: '0 auto',
                            borderRadius: '1.25rem', padding: '8px 8px 8px 16px',
                            background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)',
                        }}>
                            <button
                                onClick={handleImageUpload}
                                style={{
                                    flexShrink: 0, width: '38px', height: '38px', display: 'flex', alignItems: 'center', justifyContent: 'center',
                                    background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', color: 'rgba(255,255,255,0.6)', cursor: 'pointer',
                                    borderRadius: '10px', transition: 'all 0.2s', padding: '0'
                                }}
                                onMouseEnter={e => e.currentTarget.style.color = '#fff'}
                                onMouseLeave={e => e.currentTarget.style.color = 'rgba(255,255,255,0.6)'}
                            >
                                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909m-18 3.75h16.5a1.5 1.5 0 001.5-1.5V6a1.5 1.5 0 00-1.5-1.5H3.75A1.5 1.5 0 002.25 6v12a1.5 1.5 0 001.5 1.5zm10.5-11.25h.008v.008h-.008V8.25zm.375 0a.375.375 0 11-.75 0 .375.375 0 01.75 0z" />
                                </svg>
                            </button>
                            <input type="file" ref={fileInputRef} onChange={handleFileInput} accept="image/*" style={{ display: 'none' }} />

                            <textarea
                                className="coach-input"
                                onFocus={() => { void import('../services/rizzService').catch(() => {}); }}
                                ref={textareaRef}
                                defaultValue=""
                                onChange={handleInputChange}
                                onKeyDown={handleKeyDown}
                                placeholder={image ? "Add context..." : "What's the situation?"}
                                rows={1}
                                disabled={loading}
                                style={{
                                    flex: 1, width: 0, minWidth: 0, background: 'transparent', border: 'none', outline: 'none',
                                    color: 'white', fontSize: '15px', lineHeight: 1.6, resize: 'none',
                                    fontFamily: 'inherit', minHeight: '24px', maxHeight: '128px',
                                    opacity: loading ? 0.4 : 1,
                                }}
                            />
                            <button onClick={handleSend} disabled={!canSend} aria-label="Send"
                                style={{
                                    flexShrink: 0, width: '40px', height: '40px', borderRadius: '50%', border: 'none',
                                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                                    cursor: canSend ? 'pointer' : 'not-allowed', opacity: canSend ? 1 : 0.4,
                                    transition: 'all 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275)', paddingLeft: '2px',
                                    transform: canSend ? 'scale(1)' : 'scale(0.9)',
                                    ...(canSend
                                        ? {
                                            background: `linear-gradient(135deg, ${currentTheme.colors.primary}, ${currentTheme.colors.secondary})`,
                                            boxShadow: `0 4px 16px ${currentTheme.colors.glow}`,
                                            animation: 'coachPulseRing 2s infinite'
                                        }
                                        : { background: 'rgba(255,255,255,0.1)' }
                                    )
                                }}
                            >
                                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="white">
                                    <path d="M3.478 2.405a.75.75 0 00-.926.94l2.432 7.905H13.5a.75.75 0 010 1.5H4.984l-2.432 7.905a.75.75 0 00.926.94 60.519 60.519 0 0018.445-8.986.75.75 0 000-1.218A60.517 60.517 0 003.478 2.405z" />
                                </svg>
                            </button>
                        </div>
                    </div>
                </div>

            </div >
        </>
    );
};

export default React.memo(RizzCoach);
