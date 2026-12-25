'use client';

import { useState, useEffect } from 'react';
import api, { isCloudApiActive } from '@/lib/api';
import { useSubscriptionStore } from '@/store/subscription';
import { Button } from '@/components/ui/button';
import { AppSelect } from '@/components/ui/select';
import {
  Sparkles,
  Send,
  Loader2,
  TrendingUp,
  AlertTriangle,
  ChefHat,
  Flame,
  Clock,
  ArrowUpRight,
  DollarSign,
  PieChart,
  RefreshCw,
  CheckCircle2,
  HelpCircle,
  Lightbulb,
  Settings,
  Key,
  Eye,
  EyeOff,
  Zap,
  Check,
  X,
  ShieldCheck,
  Calendar,
  Languages,
  Mic,
  FileText,
  Truck,
  Users,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useFormatCurrency } from '@/hooks/useFormatCurrency';

interface PrepItem {
  item: string;
  station: string;
  recommended_batches: number;
  unit: string;
  confidence: string;
  urgency: 'CRITICAL' | 'HIGH' | 'NORMAL' | 'LOW';
  reasoning: string;
}

interface MatrixItem {
  name: string;
  sold: number;
  revenue: number;
  avg_price: number;
  category: string;
  strategy: string;
  advice: string;
}

interface AiConfigData {
  enabled: boolean;
  model: string;
  is_configured: boolean;
  source: string;
  has_key: boolean;
  api_key_masked: string;
  popular_models: Array<{ id: string; name: string; provider: string }>;
}

interface ForecastDay {
  forecast_date: string;
  day_of_week: string;
  predicted_revenue: number;
  confidence_low: number;
  confidence_high: number;
  is_weekend: boolean;
}

interface DailyBriefingData {
  ok: boolean;
  date: string;
  yesterday: {
    date: string;
    order_count: number;
    revenue: number;
    net_profit: number;
    gross_margin_percent: number;
  };
  today_pacing: {
    order_count: number;
    revenue: number;
  };
  baseline_7d_avg_revenue: number;
  revenue_delta_percent: number | null;
  anomalies: Array<{
    type: string;
    severity: 'info' | 'warning' | 'critical';
    message: string;
  }>;
}

interface ProcurementRec {
  ingredient_id: string;
  name: string;
  unit: string;
  current_stock: number;
  minimum_stock: number;
  daily_burn_rate: number;
  days_of_cover: number | null;
  recommended_order_qty: number;
  estimated_line_total: number;
  urgency: 'CRITICAL' | 'HIGH' | 'NORMAL';
}

interface CrmSegment {
  segment: string;
  customer_count: number;
  avg_spend: number;
  avg_orders: number;
  recommended_action: string;
}

interface ActionProposal {
  id: string;
  action_type: string;
  title: string;
  summary: string;
  status: string;
  created_at: string;
}

interface MarketingCampaign {
  id: string;
  title: string;
  channel: string;
  target_segment: string;
  message_body: string;
  offer_code?: string | null;
  status: string;
}

interface KdsEtaData {
  active_orders: number;
  active_items: number;
  estimated_wait_mins: number;
  load_level: string;
}

interface StaffBlock {
  window: string;
  avg_orders: number;
  recommended_floor_staff: number;
  recommended_kitchen_staff: number;
  total_recommended: number;
}

interface DeliveryIntelData {
  available_drivers: number;
  on_delivery_drivers: number;
  pending_delivery_orders: number;
  batching_recommended: boolean;
  recommendation: string;
}

interface OcrDraftResult {
  requires_human_review: boolean;
  invoice_number: string | null;
  invoice_date: string | null;
  tax_amount: number | null;
  total_amount: number | null;
  duplicate_detected: boolean;
  duplicate_po_number: string | null;
  warnings: string[];
}

interface AiInsightsData {
  ok: boolean;
  generated_at: string;
  weekend_boost: boolean;
  bcg_matrix: {
    stars: MatrixItem[];
    plowhorses: MatrixItem[];
    puzzles: MatrixItem[];
    dogs: MatrixItem[];
  };
  prep_forecast: PrepItem[];
  sales_forecast?: ForecastDay[];
  kitchen_metrics: {
    avg_turnaround_mins: number;
    peak_delay_station: string;
    peak_delay_item: string;
    bottleneck_risk: string;
    mitigation_tip: string;
  };
}

export default function AiInsightsPage() {
  const fmt = useFormatCurrency();

  const [insights, setInsights] = useState<AiInsightsData | null>(null);
  const [briefing, setBriefing] = useState<DailyBriefingData | null>(null);
  const [procurement, setProcurement] = useState<ProcurementRec[]>([]);
  const [crmSegments, setCrmSegments] = useState<CrmSegment[]>([]);
  const [proposals, setProposals] = useState<ActionProposal[]>([]);
  const [campaigns, setCampaigns] = useState<MarketingCampaign[]>([]);
  const [kdsEta, setKdsEta] = useState<KdsEtaData | null>(null);
  const [staffBlocks, setStaffBlocks] = useState<StaffBlock[]>([]);
  const [deliveryIntel, setDeliveryIntel] = useState<DeliveryIntelData | null>(null);
  const [ocrText, setOcrText] = useState('');
  const [ocrDraft, setOcrDraft] = useState<OcrDraftResult | null>(null);
  const [listening, setListening] = useState(false);
  const [generatingOps, setGeneratingOps] = useState(false);
  const [loading, setLoading] = useState(true);

  // OpenRouter Configuration State
  const [configOpen, setConfigOpen] = useState(false);
  const [aiConfig, setAiConfig] = useState<AiConfigData | null>(null);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [modelInput, setModelInput] = useState('openrouter/free');
  const [customModel, setCustomModel] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [testingConnection, setTestingConnection] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string; latencyMs?: number; model?: string } | null>(null);
  const [savingConfig, setSavingConfig] = useState(false);

  // Copilot chat state
  const [question, setQuestion] = useState('');
  const [answering, setAnswering] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [recentConversations, setRecentConversations] = useState<Array<{ id: string; title: string }>>([]);
  const [language, setLanguage] = useState<'en' | 'te' | 'hi'>('en');
  const [chatHistory, setChatHistory] = useState<Array<{
    role: 'user' | 'ai';
    text: string;
    action?: string;
    toolUsed?: string | null;
    poweredBy?: string;
  }>>([
    {
      role: 'ai',
      text: "Hello Chef! I'm your Order It Up AI Copilot. Ask me about prep quantities for dinner, margin optimization opportunities, or how your revenue is pacing today.",
    },
  ]);

  const subscriptionLoaded = useSubscriptionStore((s) => s.loaded);
  const canUseAiInsights = useSubscriptionStore((s) => s.hasFeature('aiCopilot'));

  const fetchInsights = async () => {
    if (isCloudApiActive() && !canUseAiInsights) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const { data } = await api.get('/ai/insights');
      if (data.ok) {
        setInsights(data);
      }
    } catch {
      toast.error('Failed to load AI insights');
    } finally {
      setLoading(false);
    }
  };

  const fetchConfig = async () => {
    try {
      const { data } = await api.get('/ai/config');
      if (data.ok) {
        setAiConfig(data);
        if (data.model) {
          setModelInput(data.model);
        }
      }
    } catch {}
  };

  const fetchBriefing = async () => {
    try {
      const [briefRes, convRes] = await Promise.all([
        api.get('/ai/briefing'),
        api.get('/ai/conversations'),
      ]);
      if (briefRes.data?.ok) {
        setBriefing(briefRes.data);
      }
      if (convRes.data?.ok) {
        setRecentConversations(convRes.data.conversations || []);
      }
    } catch {}
  };

  const handleLoadConversation = async (id: string) => {
    if (!id) {
      setConversationId(null);
      setChatHistory([
        {
          role: 'ai',
          text: "Hello Chef! I'm your Order It Up AI Copilot. Ask me about prep quantities for dinner, margin optimization opportunities, or how your revenue is pacing today.",
        },
      ]);
      return;
    }
    try {
      const { data } = await api.get(`/ai/conversations/${id}`);
      if (data.ok && Array.isArray(data.messages)) {
        setConversationId(id);
        setChatHistory(
          data.messages.map((m: any) => ({
            role: m.sender === 'user' ? 'user' : 'ai',
            text: m.content,
            action: m.action_item || undefined,
            toolUsed: m.tool_used || null,
            poweredBy: m.powered_by || undefined,
          }))
        );
      }
    } catch {
      toast.error('Failed to load conversation');
    }
  };

  const fetchRelease2Ops = async () => {
    try {
      const [procRes, crmRes, propRes, campRes, kdsRes, staffRes, delivRes] = await Promise.all([
        api.get('/ai/procurement-recommendations'),
        api.get('/ai/crm-insights'),
        api.get('/ai/proposals'),
        api.get('/ai/marketing/campaigns'),
        api.get('/ai/kds-eta'),
        api.get('/ai/staff-demand'),
        api.get('/ai/delivery-intelligence'),
      ]);
      if (procRes.data?.ok) setProcurement(procRes.data.recommendations || []);
      if (crmRes.data?.ok) setCrmSegments(crmRes.data.segments || []);
      if (propRes.data?.ok) setProposals(propRes.data.proposals || []);
      if (campRes.data?.ok) setCampaigns(campRes.data.campaigns || []);
      if (kdsRes.data?.ok) setKdsEta(kdsRes.data);
      if (staffRes.data?.ok) setStaffBlocks(staffRes.data.blocks || []);
      if (delivRes.data?.ok) setDeliveryIntel(delivRes.data);
    } catch {}
  };

  const handleVoiceInput = () => {
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      toast.error('Voice input is not supported in this browser/webview');
      return;
    }
    const recognition = new SpeechRec();
    recognition.lang = language === 'te' ? 'te-IN' : language === 'hi' ? 'hi-IN' : 'en-IN';
    recognition.interimResults = false;
    setListening(true);
    recognition.onresult = (event: any) => {
      const transcript = event?.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        setQuestion(transcript);
        void handleAsk(transcript);
      }
      setListening(false);
    };
    recognition.onerror = () => {
      setListening(false);
      toast.error('Could not capture voice input');
    };
    recognition.onend = () => setListening(false);
    recognition.start();
  };

  const handleExtractInvoiceOcr = async () => {
    if (!ocrText.trim()) return;
    setGeneratingOps(true);
    try {
      const { data } = await api.post('/ai/invoice-ocr', { raw_text: ocrText });
      if (data.ok) {
        setOcrDraft(data.draft);
        toast.success('Invoice fields extracted for review');
      }
    } catch {
      toast.error('Failed to parse invoice text');
    } finally {
      setGeneratingOps(false);
    }
  };

  const handleGenerateProposals = async () => {
    setGeneratingOps(true);
    try {
      const { data } = await api.post('/ai/proposals/generate');
      if (data.ok) {
        toast.success(`Generated ${data.generated_count} proposal(s) for review`);
        await fetchRelease2Ops();
      }
    } catch {
      toast.error('Failed to generate AI proposals');
    } finally {
      setGeneratingOps(false);
    }
  };

  const handleDecideProposal = async (id: string, decision: 'approve' | 'reject') => {
    try {
      const { data } = await api.post(`/ai/proposals/${id}/decide`, { decision });
      if (data.ok) {
        toast.success(`Proposal ${decision === 'approve' ? 'approved' : 'rejected'}`);
        await fetchRelease2Ops();
      }
    } catch {
      toast.error('Failed to update proposal');
    }
  };

  const handleGenerateMarketingDraft = async () => {
    setGeneratingOps(true);
    try {
      const { data } = await api.post('/ai/marketing/draft', {
        segment: 'At Risk',
        channel: 'whatsapp',
        occasion: 'Weekend Chef Special',
      });
      if (data.ok) {
        toast.success('Marketing draft created for approval');
        await fetchRelease2Ops();
      }
    } catch {
      toast.error('Failed to generate marketing draft');
    } finally {
      setGeneratingOps(false);
    }
  };

  const handleApproveCampaign = async (id: string) => {
    try {
      const { data } = await api.post(`/ai/marketing/campaigns/${id}/approve`);
      if (data.ok) {
        toast.success('Campaign approved');
        await fetchRelease2Ops();
      }
    } catch {
      toast.error('Failed to approve campaign');
    }
  };

  useEffect(() => {
    if (isCloudApiActive() && !subscriptionLoaded) return;
    if (isCloudApiActive() && !canUseAiInsights) {
      setLoading(false);
      return;
    }
    fetchInsights();
    fetchConfig();
    if (!isCloudApiActive()) {
      fetchBriefing();
      fetchRelease2Ops();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subscriptionLoaded, canUseAiInsights]);

  const handleTestConnection = async () => {
    setTestingConnection(true);
    setTestResult(null);
    try {
      const activeModel = modelInput === 'custom' ? customModel.trim() : modelInput;
      const { data } = await api.post('/ai/test-connection', {
        api_key: apiKeyInput.trim() || undefined,
        model: activeModel,
      });
      setTestResult(data);
      if (data.ok) {
        toast.success(data.message || 'Connected to OpenRouter!');
      } else {
        toast.error(data.message || 'Failed to connect to OpenRouter');
      }
    } catch (err: any) {
      setTestResult({ ok: false, message: err.message || 'Network error' });
      toast.error('Test connection failed');
    } finally {
      setTestingConnection(false);
    }
  };

  const handleSaveConfig = async () => {
    setSavingConfig(true);
    try {
      const activeModel = modelInput === 'custom' ? customModel.trim() : modelInput;
      const { data } = await api.post('/ai/config', {
        api_key: apiKeyInput.trim() || undefined,
        model: activeModel,
        enabled: true,
      });
      if (data.ok) {
        toast.success('AI configuration saved successfully');
        setAiConfig(data);
        setApiKeyInput('');
        fetchInsights();
      }
    } catch {
      toast.error('Failed to save AI configuration');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleAsk = async (queryToAsk?: string) => {
    const q = queryToAsk || question;
    if (!q.trim() || answering) return;

    setChatHistory((prev) => [...prev, { role: 'user', text: q }]);
    if (!queryToAsk) setQuestion('');
    setAnswering(true);

    try {
      const { data } = await api.post('/ai/ask', {
        question: q,
        conversation_id: conversationId,
        persist_conversation: true,
        language,
      });
      if (data.ok) {
        if (data.conversation_id) {
          setConversationId(data.conversation_id);
        }
        setChatHistory((prev) => [
          ...prev,
          {
            role: 'ai',
            text: data.answer,
            action: data.action_item,
            toolUsed: data.tool_used || null,
            poweredBy: data.powered_by,
          },
        ]);
      } else {
        toast.error(data.error || 'AI Copilot encountered an error');
      }
    } catch {
      toast.error('Failed to connect to AI Copilot');
    } finally {
      setAnswering(false);
    }
  };

  const QUICK_PROMPTS = [
    '🎯 Prep recommendations for tomorrow',
    '💰 Which items should I price hike for higher margins?',
    '📈 What is my sales performance today?',
    '🛵 How to optimize Swiggy & Zomato margins?',
  ];

  return (
    <div className="flex flex-col h-[calc(100vh-4rem)] p-4 md:p-6 overflow-y-auto bg-background space-y-6">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-purple-500/10 text-purple-600 dark:text-purple-400">
              <Sparkles className="size-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl font-bold tracking-tight text-foreground">
                  AI Restaurant Copilot & Intelligence
                </h1>
                {aiConfig?.is_configured ? (
                  <span className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                    <Zap className="size-3 text-emerald-600 fill-emerald-500" />
                    OpenRouter Active
                  </span>
                ) : (
                  <span className="hidden md:inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-muted text-muted-foreground border border-border">
                    Offline Local Heuristics
                  </span>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                Powered by OpenRouter LLMs with instant offline culinary & financial fallback
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setConfigOpen(!configOpen)}
            className={`border-border text-foreground hover:bg-muted ${configOpen ? 'bg-purple-50 dark:bg-purple-950/40 border-purple-300' : ''}`}
          >
            <Settings className="size-3.5 me-1.5 text-purple-600" />
            OpenRouter Settings
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={fetchInsights}
            disabled={loading}
            className="border-border text-muted-foreground hover:bg-muted"
          >
            <RefreshCw className={`size-3.5 me-1.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Models
          </Button>
        </div>
      </div>

      {/* ── OpenRouter Configuration Card (Expandable) ──────────────── */}
      {configOpen && (
        <div className="border border-purple-200 dark:border-purple-900 rounded-2xl bg-gradient-to-r from-purple-50/70 via-background to-card dark:from-purple-950/20 dark:via-background dark:to-card p-5 shadow-sm space-y-4 animate-in fade-in slide-in-from-top-2 duration-200">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <div className="p-1.5 rounded-lg bg-purple-600 text-white">
                <Zap className="size-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-foreground">OpenRouter AI Integration Settings</h3>
                <p className="text-xs text-muted-foreground">
                  Connect any free or custom OpenRouter LLM for conversational waiters and executive analytics
                </p>
              </div>
            </div>
            <button
              onClick={() => setConfigOpen(false)}
              className="p-1 rounded-md hover:bg-muted text-muted-foreground"
            >
              <X className="size-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* API Key */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                <Key className="size-3.5 text-purple-600" />
                OpenRouter API Key
                {aiConfig?.has_key && (
                  <span className="text-[10px] font-normal text-emerald-600 flex items-center gap-0.5">
                    <ShieldCheck className="size-3" /> Configured ({aiConfig.api_key_masked})
                  </span>
                )}
              </label>
              <div className="relative">
                <input
                  type={showKey ? 'text' : 'password'}
                  placeholder={aiConfig?.has_key ? 'Enter new key to update...' : 'sk-or-v1-...'}
                  value={apiKeyInput}
                  onChange={(e) => setApiKeyInput(e.target.value)}
                  className="w-full text-xs px-3 py-2 pe-9 rounded-xl border border-border bg-card text-foreground focus:outline-none focus:ring-2 focus:ring-purple-500 font-mono"
                />
                <button
                  type="button"
                  onClick={() => setShowKey(!showKey)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  {showKey ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                </button>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Get a free API key at <a href="https://openrouter.ai/keys" target="_blank" rel="noopener noreferrer" className="text-purple-600 underline hover:text-purple-500">openrouter.ai/keys</a>. Free models do not require credits.
              </p>
            </div>

            {/* Model Selection */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                <Sparkles className="size-3.5 text-purple-600" />
                Model Selection (Recommended Free Models)
              </label>
              <AppSelect
                value={modelInput}
                onValueChange={setModelInput}
                className="w-full rounded-xl text-xs"
                options={[
                  ...(aiConfig?.popular_models || [
                    { id: 'openrouter/free', name: 'OpenRouter Free Auto-Router (Recommended)', provider: 'OpenRouter' },
                    { id: 'google/gemma-4-31b-it:free', name: 'Google Gemma 4 31B (Free)', provider: 'Google' },
                    { id: 'google/gemma-4-26b-a4b-it:free', name: 'Google Gemma 4 26B A4B (Free)', provider: 'Google' },
                    { id: 'nvidia/nemotron-3.5-lightning:free', name: 'NVIDIA Nemotron 3.5 Lightning (Free)', provider: 'NVIDIA' },
                  ]).map((m) => ({ value: m.id, label: m.name })),
                  { value: 'custom', label: '-- Custom Model Identifier --' },
                ]}
              />

              {modelInput === 'custom' && (
                <input
                  type="text"
                  placeholder="e.g. meta-llama/llama-3.3-70b-instruct:free"
                  value={customModel}
                  onChange={(e) => setCustomModel(e.target.value)}
                  className="w-full text-xs px-3 py-2 mt-1.5 rounded-xl border border-border bg-card text-foreground font-mono"
                />
              )}
            </div>
          </div>

          {/* Test Status Feedback */}
          {testResult && (
            <div className={`p-3 rounded-xl text-xs flex items-center justify-between ${testResult.ok ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800' : 'bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300 border border-red-200 dark:border-red-800'}`}>
              <div className="flex items-center gap-2">
                {testResult.ok ? <CheckCircle2 className="size-4 text-emerald-600" /> : <AlertTriangle className="size-4 text-red-600" />}
                <span>{testResult.message}</span>
              </div>
              {testResult.latencyMs && (
                <span className="font-mono text-[11px] font-bold">
                  Latency: {testResult.latencyMs}ms
                </span>
              )}
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-border">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleTestConnection}
              disabled={testingConnection}
              className="text-xs"
            >
              {testingConnection ? <Loader2 className="size-3.5 animate-spin me-1.5" /> : <Zap className="size-3.5 me-1.5 text-amber-500" />}
              Test Connection
            </Button>

            <Button
              type="button"
              size="sm"
              onClick={handleSaveConfig}
              disabled={savingConfig}
              className="text-xs bg-purple-600 hover:bg-purple-700 text-white"
            >
              {savingConfig ? <Loader2 className="size-3.5 animate-spin me-1.5" /> : <Check className="size-3.5 me-1.5" />}
              Save Configuration
            </Button>
          </div>
        </div>
      )}

      {/* ── 0. Proactive Daily Executive Briefing ───────────────────── */}
      {briefing && (
        <div className="border border-border rounded-2xl bg-card p-5 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TrendingUp className="size-5 text-emerald-600" />
              <div>
                <h2 className="text-base font-bold text-foreground">Daily Executive Briefing</h2>
                <p className="text-xs text-muted-foreground">
                  Yesterday ({briefing.yesterday.date}) vs 7-day daily baseline ({fmt(briefing.baseline_7d_avg_revenue)})
                </p>
              </div>
            </div>
            {briefing.revenue_delta_percent !== null && (
              <span
                className={`text-xs font-bold px-2.5 py-1 rounded-full self-start sm:self-auto ${
                  briefing.revenue_delta_percent >= 0
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : 'bg-red-100 text-red-800 dark:bg-red-950/40 dark:text-red-300'
                }`}
              >
                {briefing.revenue_delta_percent >= 0 ? '+' : ''}
                {briefing.revenue_delta_percent}% vs 7d avg
              </span>
            )}
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                window.open(`${api.defaults.baseURL || '/api'}/ai/export/briefing.csv`, '_blank');
              }}
              className="text-xs h-7 px-2.5"
            >
              Export CSV
            </Button>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-xl border border-border bg-muted/30">
              <span className="text-xs text-muted-foreground">Today&apos;s Live Pacing</span>
              <div className="text-lg font-black text-foreground mt-1">{fmt(briefing.today_pacing.revenue)}</div>
              <div className="text-[11px] text-muted-foreground">{briefing.today_pacing.order_count} order(s)</div>
            </div>
            <div className="p-3.5 rounded-xl border border-border bg-muted/30">
              <span className="text-xs text-muted-foreground">Yesterday&apos;s Revenue</span>
              <div className="text-lg font-black text-foreground mt-1">{fmt(briefing.yesterday.revenue)}</div>
              <div className="text-[11px] text-muted-foreground">{briefing.yesterday.order_count} order(s)</div>
            </div>
            <div className="p-3.5 rounded-xl border border-border bg-muted/30">
              <span className="text-xs text-muted-foreground">Yesterday&apos;s Net Profit</span>
              <div className="text-lg font-black text-emerald-600 mt-1">{fmt(briefing.yesterday.net_profit)}</div>
              <div className="text-[11px] text-muted-foreground">
                Gross margin: {briefing.yesterday.gross_margin_percent}%
              </div>
            </div>
            <div className="p-3.5 rounded-xl border border-border bg-muted/30">
              <span className="text-xs text-muted-foreground">Active Alerts</span>
              <div className="text-lg font-black text-amber-600 mt-1">{briefing.anomalies.length}</div>
              <div className="text-[11px] text-muted-foreground">Stock, revenue &amp; audit checks</div>
            </div>
          </div>

          {briefing.anomalies.length > 0 && (
            <div className="space-y-2">
              {briefing.anomalies.map((a, idx) => (
                <div
                  key={idx}
                  className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                    a.severity === 'critical'
                      ? 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-800 dark:text-red-200'
                      : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900 text-amber-800 dark:text-amber-200'
                  }`}
                >
                  <AlertTriangle className="size-4 shrink-0 mt-0.5" />
                  <span>{a.message}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── 1. "Ask OIU" Conversational Copilot ─────────────────────── */}
      <div className="border border-purple-200 dark:border-purple-950/60 rounded-2xl bg-gradient-to-b from-purple-50/40 via-card to-card dark:from-purple-950/10 dark:via-card dark:to-card p-5 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-2.5 h-2.5 rounded-full bg-purple-600 animate-pulse" />
            <h2 className="text-base font-bold text-foreground">Ask OIU AI Copilot</h2>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {recentConversations.length > 0 && (
              <select
                aria-label="Previous conversations"
                value={conversationId || ''}
                onChange={(e) => { void handleLoadConversation(e.target.value); }}
                className="px-2 py-1 rounded-lg border border-border bg-card text-foreground text-xs max-w-[180px]"
              >
                <option value="">New Conversation</option>
                {recentConversations.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title || c.id.slice(0, 8)}
                  </option>
                ))}
              </select>
            )}
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Languages className="size-3.5 text-purple-600" />
              <select
                aria-label="Copilot language"
                value={language}
                onChange={(e) => setLanguage(e.target.value as 'en' | 'te' | 'hi')}
                className="px-2 py-1 rounded-lg border border-border bg-card text-foreground text-xs"
              >
                <option value="en">English</option>
                <option value="te">తెలుగు (Telugu)</option>
                <option value="hi">हिन्दी (Hindi)</option>
              </select>
            </div>
            <span className="text-[11px] font-semibold text-purple-700 dark:text-purple-300 bg-purple-100 dark:bg-purple-950/40 px-2.5 py-0.5 rounded-full">
              Real-time Sales &amp; Menu Grounding
            </span>
          </div>
        </div>

        {/* Chat History Box */}
        <div className="space-y-3 max-h-64 overflow-y-auto pe-1">
          {chatHistory.map((msg, idx) => (
            <div
              key={idx}
              className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm ${
                  msg.role === 'user'
                    ? 'bg-brand text-white rounded-br-xs'
                    : 'bg-card border border-border text-foreground rounded-bl-xs shadow-xs'
                }`}
              >
                <p className="leading-relaxed">{msg.text}</p>
                {msg.toolUsed && (
                  <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    <span className="px-1.5 py-0.5 rounded bg-muted font-mono">{msg.toolUsed}</span>
                    {msg.poweredBy && (
                      <span>· {msg.poweredBy === 'openrouter' ? 'OpenRouter LLM' : 'Local SQLite Analytics'}</span>
                    )}
                  </div>
                )}
                {msg.action && (
                  <div className="mt-2.5 pt-2 border-t border-border/60 flex items-center gap-1.5 text-xs text-purple-700 dark:text-purple-300 font-semibold">
                    <Lightbulb className="size-3.5 shrink-0" />
                    <span>Recommended Action: {msg.action}</span>
                  </div>
                )}
              </div>
            </div>
          ))}
          {answering && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground italic py-1">
              <Loader2 className="size-3.5 animate-spin text-purple-600" />
              <span>Analyzing live tenant orders, food costs, and hourly run rates...</span>
            </div>
          )}
        </div>

        {/* Quick Question Chips */}
        <div className="flex items-center gap-1.5 flex-wrap pt-1">
          <span className="text-xs text-muted-foreground me-1 flex items-center gap-1">
            <HelpCircle className="size-3" /> Quick Prompts:
          </span>
          {QUICK_PROMPTS.map((prompt, i) => (
            <button
              key={i}
              onClick={() => handleAsk(prompt)}
              disabled={answering}
              className="text-xs px-2.5 py-1 rounded-full border border-purple-200 dark:border-purple-900 bg-card hover:bg-purple-50 dark:hover:bg-purple-950/40 text-foreground transition-colors disabled:opacity-50"
            >
              {prompt}
            </button>
          ))}
        </div>

        {/* Ask Input Bar */}
        <div className="flex gap-2">
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleAsk();
            }}
            placeholder="Ask anything (e.g. How can we cut food waste by 15% this weekend?)"
            className="flex-1 px-4 py-2.5 bg-background border border-border rounded-xl text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-purple-500/30"
          />
          <Button
            type="button"
            variant="outline"
            onClick={handleVoiceInput}
            disabled={answering || listening}
            title="Voice input (English / Telugu / Hindi)"
            className="rounded-xl px-3"
          >
            <Mic className={`size-4 ${listening ? 'text-red-600 animate-pulse' : 'text-purple-600'}`} />
          </Button>
          <Button
            onClick={() => handleAsk()}
            disabled={answering || !question.trim()}
            className="bg-purple-600 hover:bg-purple-700 text-white rounded-xl px-5"
          >
            {answering ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
          </Button>
        </div>
      </div>

      {/* ── 2. Tomorrow's Smart Prep Forecast ──────────────────────── */}
      <div className="border border-border rounded-2xl bg-card overflow-hidden shadow-sm">
        <div className="p-4 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-muted/40">
          <div className="flex items-center gap-2">
            <ChefHat className="size-5 text-brand" />
            <div>
              <h2 className="text-base font-bold text-foreground">Tomorrow's Smart Prep Schedule</h2>
              <p className="text-xs text-muted-foreground">
                Predictive batch quantities to prevent 8:00 PM kitchen stockouts and eliminate over-prepping food waste
              </p>
            </div>
          </div>
          {insights?.weekend_boost && (
            <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 flex items-center gap-1 self-start sm:self-auto">
              <Flame className="size-3.5 fill-amber-600" />
              +35% Weekend Surge Multiplier Applied
            </span>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm border-collapse">
            <thead>
              <tr className="border-b border-border bg-muted/20 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                <th className="py-3 px-4">Item & Batch Base</th>
                <th className="py-3 px-4">Kitchen Station</th>
                <th className="py-3 px-4">Recommended Prep</th>
                <th className="py-3 px-4">AI Confidence</th>
                <th className="py-3 px-4">Urgency</th>
                <th className="py-3 px-4">Rationale</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {(insights?.prep_forecast || []).map((p, idx) => (
                <tr key={idx} className="hover:bg-muted/30 transition-colors">
                  <td className="py-3.5 px-4 font-bold text-foreground">{p.item}</td>
                  <td className="py-3.5 px-4 text-xs text-muted-foreground">{p.station}</td>
                  <td className="py-3.5 px-4">
                    <span className="font-extrabold text-brand font-mono text-base">
                      {p.recommended_batches}
                    </span>{' '}
                    <span className="text-xs text-muted-foreground">{p.unit}</span>
                  </td>
                  <td className="py-3.5 px-4 text-xs font-semibold text-emerald-600">
                    {p.confidence}
                  </td>
                  <td className="py-3.5 px-4">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${
                        p.urgency === 'CRITICAL'
                          ? 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300'
                          : p.urgency === 'HIGH'
                          ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                          : 'bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
                      }`}
                    >
                      {p.urgency}
                    </span>
                  </td>
                  <td className="py-3.5 px-4 text-xs text-muted-foreground max-w-xs">
                    {p.reasoning}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── 2b. 7-Day Revenue Forecast ──────────────────────────────── */}
      {insights?.sales_forecast && insights.sales_forecast.length > 0 && (
        <div className="border border-border rounded-2xl bg-card p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Calendar className="size-5 text-purple-600" />
              <div>
                <h2 className="text-base font-bold text-foreground">7-Day Sales &amp; Demand Forecast</h2>
                <p className="text-xs text-muted-foreground">
                  Cached locally for offline access based on 28-day weekday velocity
                </p>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
            {insights.sales_forecast.map((day) => (
              <div
                key={day.forecast_date}
                className={`p-3 rounded-xl border ${
                  day.is_weekend
                    ? 'border-purple-200 dark:border-purple-900 bg-purple-50/40 dark:bg-purple-950/10'
                    : 'border-border bg-muted/20'
                }`}
              >
                <div className="flex items-center justify-between text-xs font-bold text-foreground">
                  <span>{day.day_of_week}</span>
                  <span className="text-[10px] text-muted-foreground">{day.forecast_date.slice(5)}</span>
                </div>
                <div className="text-sm font-black text-foreground mt-1.5">{fmt(day.predicted_revenue)}</div>
                <div className="text-[10px] text-muted-foreground mt-0.5">
                  {fmt(day.confidence_low)} – {fmt(day.confidence_high)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── 2c. Release 2: Smart Procurement & CRM Segments ─────────── */}
      {(procurement.length > 0 || crmSegments.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Smart Procurement */}
          <div className="border border-border rounded-2xl bg-card p-5 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-foreground">Smart Procurement Recommendations</h2>
              <span className="text-xs font-semibold text-amber-700 bg-amber-100 dark:bg-amber-950/40 dark:text-amber-300 px-2.5 py-0.5 rounded-full">
                {procurement.length} item(s) to reorder
              </span>
            </div>
            {procurement.length === 0 ? (
              <p className="text-xs text-muted-foreground">All ingredients have healthy stock cover.</p>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {procurement.slice(0, 6).map((rec) => (
                  <div key={rec.ingredient_id} className="p-3 rounded-xl border border-border bg-muted/20 flex items-center justify-between text-xs">
                    <div>
                      <div className="font-bold text-foreground">{rec.name}</div>
                      <div className="text-muted-foreground">
                        Stock: {rec.current_stock} {rec.unit} · Burn: {rec.daily_burn_rate}/day
                        {rec.days_of_cover !== null ? ` · ${rec.days_of_cover}d cover` : ''}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-extrabold text-brand">Order {rec.recommended_order_qty} {rec.unit}</div>
                      <div className="text-[11px] text-muted-foreground">Est. {fmt(rec.estimated_line_total)}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* CRM RFM Segments */}
          <div className="border border-border rounded-2xl bg-card p-5 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-foreground">Customer Intelligence (RFM Segments)</h2>
              <span className="text-xs font-semibold text-blue-700 bg-blue-100 dark:bg-blue-950/40 dark:text-blue-300 px-2.5 py-0.5 rounded-full">
                PII-Safe Analytics
              </span>
            </div>
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {crmSegments.map((seg) => (
                <div key={seg.segment} className="p-3 rounded-xl border border-border bg-muted/20 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="font-bold text-foreground">{seg.segment} ({seg.customer_count})</div>
                    <div className="text-[11px] text-muted-foreground">{seg.recommended_action}</div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-bold text-foreground">{fmt(seg.avg_spend)}</div>
                    <div className="text-[11px] text-muted-foreground">{seg.avg_orders} avg orders</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ── 2d. Release 3 & 4: Approval-Gated Proposals & Marketing ── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Approval-Gated Proposals */}
        <div className="border border-border rounded-2xl bg-card p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-foreground">AI Action Proposals (Approval-Gated)</h2>
              <p className="text-xs text-muted-foreground">AI identifies actions; owner approval is required before execution</p>
            </div>
            <Button size="sm" variant="outline" onClick={handleGenerateProposals} disabled={generatingOps} className="text-xs">
              Generate
            </Button>
          </div>
          {proposals.length === 0 ? (
            <p className="text-xs text-muted-foreground">No proposals yet. Click Generate to scan stock and CRM alerts.</p>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {proposals.slice(0, 5).map((p) => (
                <div key={p.id} className="p-3 rounded-xl border border-border bg-muted/20 space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-bold text-foreground">{p.title}</div>
                      <div className="text-muted-foreground mt-0.5">{p.summary}</div>
                    </div>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                      p.status === 'approved'
                        ? 'bg-emerald-100 text-emerald-700'
                        : p.status === 'rejected'
                          ? 'bg-red-100 text-red-700'
                          : 'bg-amber-100 text-amber-700'
                    }`}>
                      {p.status}
                    </span>
                  </div>
                  {p.status === 'proposed' && (
                    <div className="flex items-center gap-2 pt-1">
                      <Button size="sm" onClick={() => handleDecideProposal(p.id, 'approve')} className="h-7 px-2.5 text-[11px] bg-emerald-600 hover:bg-emerald-700 text-white">
                        Approve
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => handleDecideProposal(p.id, 'reject')} className="h-7 px-2.5 text-[11px]">
                        Reject
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Marketing Drafts */}
        <div className="border border-border rounded-2xl bg-card p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-foreground">AI Marketing Drafts</h2>
              <p className="text-xs text-muted-foreground">Menu-grounded WhatsApp &amp; win-back campaigns with opt-out checks</p>
            </div>
            <Button size="sm" variant="outline" onClick={handleGenerateMarketingDraft} disabled={generatingOps} className="text-xs">
              New Draft
            </Button>
          </div>
          {campaigns.length === 0 ? (
            <p className="text-xs text-muted-foreground">No campaign drafts yet. Click New Draft to create one.</p>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {campaigns.slice(0, 5).map((c) => (
                <div key={c.id} className="p-3 rounded-xl border border-border bg-muted/20 space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-bold text-foreground">{c.title}</div>
                      <div className="text-muted-foreground mt-0.5 line-clamp-2">{c.message_body}</div>
                    </div>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                      c.status === 'approved' ? 'bg-emerald-100 text-emerald-700' : 'bg-blue-100 text-blue-700'
                    }`}>
                      {c.status}
                    </span>
                  </div>
                  {c.status === 'draft' && (
                    <Button size="sm" onClick={() => handleApproveCampaign(c.id)} className="h-7 px-2.5 text-[11px] bg-purple-600 hover:bg-purple-700 text-white">
                      Approve Draft
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ── 2e. Live KDS ETA, Staff Demand, Delivery & Invoice OCR ─── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="border border-border rounded-2xl bg-card p-5 shadow-sm space-y-4">
          <div className="flex items-center gap-2">
            <Users className="size-5 text-purple-600" />
            <h2 className="text-base font-bold text-foreground">Live Kitchen ETA, Staff &amp; Delivery Pulse</h2>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-xl border border-border bg-muted/20">
              <div className="text-muted-foreground">Live KDS Wait ETA</div>
              <div className="text-lg font-black text-foreground mt-1">
                {kdsEta ? `${kdsEta.estimated_wait_mins} mins` : '—'}
              </div>
              <div className="text-[11px] text-muted-foreground">
                {kdsEta ? `${kdsEta.active_orders} active orders · ${kdsEta.load_level}` : 'Loading...'}
              </div>
            </div>
            <div className="p-3 rounded-xl border border-border bg-muted/20">
              <div className="text-muted-foreground flex items-center gap-1">
                <Truck className="size-3.5" /> Delivery Dispatch
              </div>
              <div className="text-lg font-black text-foreground mt-1">
                {deliveryIntel ? `${deliveryIntel.available_drivers} Free` : '—'}
              </div>
              <div className="text-[11px] text-muted-foreground">
                {deliveryIntel ? `${deliveryIntel.pending_delivery_orders} pending` : 'Loading...'}
              </div>
            </div>
          </div>

          {deliveryIntel && (
            <div className="text-xs text-muted-foreground bg-muted/20 p-2.5 rounded-xl border border-border">
              {deliveryIntel.recommendation}
            </div>
          )}

          {staffBlocks.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-bold text-foreground">Recommended Shift Coverage</div>
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                {staffBlocks.map((b) => (
                  <div key={b.window} className="p-2 rounded-lg border border-border bg-muted/10">
                    <div className="font-semibold text-foreground">{b.window}</div>
                    <div className="text-muted-foreground">
                      Floor {b.recommended_floor_staff} · Kitchen {b.recommended_kitchen_staff} ({b.avg_orders} avg orders)
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Invoice OCR Draft */}
        <div className="border border-border rounded-2xl bg-card p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FileText className="size-5 text-brand" />
              <div>
                <h2 className="text-base font-bold text-foreground">Purchase Invoice OCR (Human Review)</h2>
                <p className="text-xs text-muted-foreground">Paste scanned invoice text to extract fields and check duplicates</p>
              </div>
            </div>
          </div>
          <textarea
            rows={3}
            value={ocrText}
            onChange={(e) => setOcrText(e.target.value)}
            placeholder="Paste invoice text (e.g. Invoice No: INV-2026-004 | Date: 2026-12-21 | GST: 180 | Grand Total: 3780)"
            className="w-full rounded-xl border border-border bg-background p-3 text-xs text-foreground"
          />
          <div className="flex justify-end">
            <Button size="sm" onClick={handleExtractInvoiceOcr} disabled={generatingOps || !ocrText.trim()} className="text-xs">
              Extract Invoice Draft
            </Button>
          </div>
          {ocrDraft && (
            <div className="p-3 rounded-xl border border-border bg-muted/20 text-xs space-y-1">
              <div className="flex items-center justify-between font-bold text-foreground">
                <span>Invoice: {ocrDraft.invoice_number || 'Not detected'}</span>
                <span>Total: {ocrDraft.total_amount !== null ? fmt(ocrDraft.total_amount) : '—'}</span>
              </div>
              <div className="text-muted-foreground">
                Date: {ocrDraft.invoice_date || '—'} · Tax: {ocrDraft.tax_amount !== null ? fmt(ocrDraft.tax_amount) : '—'}
              </div>
              {ocrDraft.duplicate_detected && (
                <div className="text-red-600 font-semibold">
                  Duplicate warning: already exists in {ocrDraft.duplicate_po_number}
                </div>
              )}
              {ocrDraft.warnings.map((w, i) => (
                <div key={i} className="text-[11px] text-amber-700 dark:text-amber-300">{w}</div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ── 3. Dynamic Menu Engineering (BCG Matrix) ───────────────── */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-foreground flex items-center gap-2">
              <PieChart className="size-5 text-blue-600" />
              Menu Engineering & Profit Optimizer (BCG Matrix)
            </h2>
            <p className="text-xs text-muted-foreground">
              Categorizes your menu items by sales volume and profit margin to unlock maximum net profitability
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* STARS */}
          <div className="border border-emerald-200 dark:border-emerald-950/50 bg-emerald-50/30 dark:bg-emerald-950/10 rounded-2xl p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-emerald-800 dark:text-emerald-300 font-extrabold text-sm">
                <span>🌟 Stars (High Volume · High Profit)</span>
              </div>
              <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-100 dark:bg-emerald-900/40 px-2 py-0.5 rounded-full">
                Protect & Feature
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              The engines of your restaurant. Never alter recipes or reduce portions. Prime candidates for website & menu hero banners.
            </p>
            <div className="space-y-2">
              {(insights?.bcg_matrix?.stars || []).map((item, idx) => (
                <div key={idx} className="bg-card border border-border rounded-xl p-3 flex items-center justify-between">
                  <div>
                    <div className="font-bold text-sm text-foreground">{item.name}</div>
                    <div className="text-xs text-muted-foreground">{item.sold} orders · {fmt(item.revenue)}</div>
                  </div>
                  <span className="text-xs font-semibold text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-1 rounded-md">
                    {fmt(item.avg_price)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* PLOWHORSES */}
          <div className="border border-amber-200 dark:border-amber-950/50 bg-amber-50/30 dark:bg-amber-950/10 rounded-2xl p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-amber-800 dark:text-amber-300 font-extrabold text-sm">
                <span>🐎 Plowhorses (High Volume · Low Margin)</span>
              </div>
              <span className="text-[11px] font-semibold text-amber-700 bg-amber-100 dark:bg-amber-900/40 px-2 py-0.5 rounded-full">
                Price Hike Candidates
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              Popular crowd favorites that suffer from rising food costs. Guests have high loyalty and tolerate a +₹15 to +₹20 price hike.
            </p>
            <div className="space-y-2">
              {(insights?.bcg_matrix?.plowhorses || []).map((item, idx) => (
                <div key={idx} className="bg-card border border-border rounded-xl p-3 flex flex-col gap-1.5">
                  <div className="flex items-center justify-between">
                    <div className="font-bold text-sm text-foreground">{item.name}</div>
                    <span className="text-xs font-bold text-amber-700">{fmt(item.avg_price)}</span>
                  </div>
                  <div className="text-[11px] text-muted-foreground">{item.advice}</div>
                </div>
              ))}
            </div>
          </div>

          {/* PUZZLES */}
          <div className="border border-blue-200 dark:border-blue-950/50 bg-blue-50/30 dark:bg-blue-950/10 rounded-2xl p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-blue-800 dark:text-blue-300 font-extrabold text-sm">
                <span>🧩 Puzzles (Low Volume · High Profit)</span>
              </div>
              <span className="text-[11px] font-semibold text-blue-700 bg-blue-100 dark:bg-blue-900/40 px-2 py-0.5 rounded-full">
                Promote & Upsell
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              Highly lucrative items that customers overlook. Have servers actively recommend them or pair them as combo add-ons.
            </p>
            <div className="space-y-2">
              {(insights?.bcg_matrix?.puzzles || []).map((item, idx) => (
                <div key={idx} className="bg-card border border-border rounded-xl p-3 flex flex-col gap-1.5">
                  <div className="flex items-center justify-between">
                    <div className="font-bold text-sm text-foreground">{item.name}</div>
                    <span className="text-xs font-bold text-blue-700">{fmt(item.avg_price)}</span>
                  </div>
                  <div className="text-[11px] text-muted-foreground">{item.advice}</div>
                </div>
              ))}
            </div>
          </div>

          {/* DOGS */}
          <div className="border border-red-200 dark:border-red-950/50 bg-red-50/30 dark:bg-red-950/10 rounded-2xl p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-red-800 dark:text-red-300 font-extrabold text-sm">
                <span>🐕 Dogs (Low Volume · Low Profit)</span>
              </div>
              <span className="text-[11px] font-semibold text-red-700 bg-red-100 dark:bg-red-900/40 px-2 py-0.5 rounded-full">
                Retire or Re-engineer
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              Dishes occupying kitchen mise-en-place and inventory capital without contributing to profit. Replace with seasonal specials.
            </p>
            <div className="space-y-2">
              {(insights?.bcg_matrix?.dogs || []).map((item, idx) => (
                <div key={idx} className="bg-card border border-border rounded-xl p-3 flex flex-col gap-1.5">
                  <div className="flex items-center justify-between">
                    <div className="font-bold text-sm text-foreground">{item.name}</div>
                    <span className="text-xs font-bold text-red-700">{fmt(item.avg_price)}</span>
                  </div>
                  <div className="text-[11px] text-muted-foreground">{item.advice}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* ── 4. Kitchen Bottleneck Detective ─────────────────────────── */}
      <div className="border border-border rounded-2xl bg-card p-5 shadow-sm space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Clock className="size-5 text-orange-500" />
            <h2 className="text-base font-bold text-foreground">Kitchen Bottleneck Detective</h2>
          </div>
          <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-orange-100 text-orange-800 dark:bg-orange-950/40 dark:text-orange-300">
            Avg Turnaround: {insights?.kitchen_metrics?.avg_turnaround_mins || 16.4} mins
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="p-3.5 rounded-xl border border-border bg-muted/30">
            <span className="text-xs text-muted-foreground">Peak Delay Station</span>
            <div className="text-base font-black text-foreground mt-1">
              {insights?.kitchen_metrics?.peak_delay_station || 'Tandoor & Clay Oven'}
            </div>
          </div>
          <div className="p-3.5 rounded-xl border border-border bg-muted/30">
            <span className="text-xs text-muted-foreground">Highest Latency Item</span>
            <div className="text-base font-black text-foreground mt-1">
              {insights?.kitchen_metrics?.peak_delay_item || 'Tandoori Chicken Platter'}
            </div>
          </div>
          <div className="p-3.5 rounded-xl border border-border bg-muted/30">
            <span className="text-xs text-muted-foreground">Bottleneck Severity</span>
            <div className="text-base font-black text-amber-600 mt-1">
              {insights?.kitchen_metrics?.bottleneck_risk || 'MODERATE'}
            </div>
          </div>
        </div>

        <div className="p-3 rounded-xl bg-purple-50 dark:bg-purple-950/20 border border-purple-200 dark:border-purple-900 flex items-start gap-2.5 text-xs text-purple-900 dark:text-purple-200">
          <Lightbulb className="size-4 shrink-0 text-purple-600 mt-0.5" />
          <div>
            <span className="font-bold">AI Mitigation Advice: </span>
            {insights?.kitchen_metrics?.mitigation_tip || 'Pre-roast tandoori meats to 70% par-cooked stage at 6:30 PM before dinner peak.'}
          </div>
        </div>
      </div>
    </div>
  );
}
