/**
 * BriefReady API Server
 * Professional, validated, and secure backend.
 */

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const { z } = require('zod');

// ==========================================
// 1. ANALYSIS ENGINE
// ==========================================
const analyseEngine = (() => {
  const VAGUE_TERMS = [
    'modern', 'simple', 'quickly', 'asap', 'fast', 'clean', 'minimal',
    'professional', 'easy to use', 'intuitive', 'flexible', 'soon',
    'user-friendly', 'nice', 'good', 'beautiful', 'smart', 'robust',
    'scalable', 'affordable', 'reasonable', 'high quality', 'low cost'
  ];

  const DIMENSIONS = ['deliverables', 'features', 'constraints', 'dates', 'responsibilities', 'content', 'budget'];

  const findQuote = (text, phrase) => {
    if (!phrase) return null;
    const lower = text.toLowerCase();
    const idx = lower.indexOf(phrase.toLowerCase());
    if (idx === -1) return null;

    let start = idx;
    let end = idx + phrase.length;
    const sentenceEnders = ['.', '!', '?', '\n', ';'];

    while (start > 0 && !sentenceEnders.includes(text[start - 1])) start--;
    while (end < text.length && !sentenceEnders.includes(text[end])) end++;

    let quote = text.slice(start, end).trim();
    if (quote.length > 160) {
      const relStart = idx - start;
      const qStart = Math.max(0, relStart - 40);
      const qEnd = Math.min(quote.length, relStart + phrase.length + 60);
      quote = quote.substring(qStart, qEnd);
      if (qStart > 0) quote = '...' + quote;
      if (qEnd < quote.length) quote = quote + '...';
    }
    return quote;
  };

  const verifyQuote = (text, quote) => {
    if (!quote) return false;
    const clean = quote.replace(/^\.\.\./, '').replace(/\.\.\.$/, '').replace(/^["']|["']$/g, '').trim();
    return clean.length > 0 && text.toLowerCase().includes(clean.toLowerCase());
  };

  return {
    process: (rawText) => {
      const text = (rawText || '').trim();
      if (!text) return { confirmed: [], unclear: [], missing: [], checklist: [], questions: [], score: 0 };

      const lower = text.toLowerCase();
      const confirmed = [];
      const unclear = [];
      const missing = [];
      const checklist = [];
      const questions = [];

      // --- CONFIRMED ---
      if (/\b(mobile|responsive|phone|tablet|desktop)\b/.test(lower)) {
        const phrase = lower.includes('responsive') ? 'responsive' : lower.includes('mobile') ? 'mobile' : 'desktop';
        const q = findQuote(text, phrase);
        confirmed.push({ id: 'c-mobile', dimension: 'constraints', text: 'Mobile/responsive support required', quote: q, verified: verifyQuote(text, q) });
        checklist.push({ id: 'chk-mobile', text: 'Ensure mobile/responsive design', source: 'confirmed' });
      }

      if (/we['’]?ll provide|i['’]?ll send|provide the (text|images|content)|send you the photos/i.test(text)) {
        const q = findQuote(text, 'provide') || findQuote(text, 'send');
        confirmed.push({ id: 'c-content', dimension: 'responsibilities', text: 'Client provides content', quote: q, verified: verifyQuote(text, q) });
      }

      const productMatch = text.match(/(\d+)\s*(products|items|photos|pages)/i);
      if (productMatch) {
        confirmed.push({ id: 'c-count', dimension: 'deliverables', text: `${productMatch[1]} ${productMatch[2]} specified`, quote: productMatch[0], verified: true });
        checklist.push({ id: 'chk-count', text: `Handle ${productMatch[1]} ${productMatch[2]}`, source: 'confirmed' });
      }

      const featurePatterns = [
        { regex: /\bcontact page\b/i, text: 'Contact page required', key: 'contact' },
        { regex: /\bshopping cart\b/i, text: 'Shopping cart required', key: 'cart' },
        { regex: /\bcheckout\b/i, text: 'Checkout flow required', key: 'checkout' },
        { regex: /\buser login\b|\blogin\b/i, text: 'User authentication required', key: 'login' },
        { regex: /\bdashboard\b/i, text: 'Dashboard required', key: 'dashboard' }
      ];

      featurePatterns.forEach(fp => {
        const match = text.match(fp.regex);
        if (match) {
          const q = findQuote(text, match[0]);
          confirmed.push({ id: `c-${fp.key}`, dimension: 'features', text: fp.text, quote: q, verified: verifyQuote(text, q) });
          checklist.push({ id: `chk-${fp.key}`, text: fp.text, source: 'confirmed' });
        }
      });

      // --- UNCLEAR ---
      const seenUnclear = new Set();
      VAGUE_TERMS.forEach(term => {
        const regex = new RegExp(`\\b${term}\\b`, 'i');
        const match = text.match(regex);
        if (match && !seenUnclear.has(term)) {
          seenUnclear.add(term);
          const q = findQuote(text, match[0]);
          unclear.push({ id: `u-${term}`, dimension: 'constraints', text: `Vague term: "${match[0]}"`, quote: q, verified: verifyQuote(text, q) });
        }
      });

      // --- MISSING ---
      const seenMissing = new Set();
      const addMissing = (field, text, qText) => {
        if (seenMissing.has(field)) return;
        seenMissing.add(field);
        missing.push({ id: `m-${field}`, dimension: field, text });
        questions.push({ id: `q-${field}`, text: qText });
      };

      if (!/\b\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b|\bend of (?:this |next )?(?:week|month|year)\b|\bwithin \d+ (?:days?|weeks?|months?)\b/i.test(text)) {
        addMissing('dates', 'Specific deadline not stated', 'What specific date do you need the project delivered by?');
      }
      if (/\b(website|site|web|landing page)\b/i.test(lower) && !/\b\d+\s*pages?\b/i.test(text) && !/single[- ]page|landing page/i.test(text)) {
        addMissing('deliverables', 'Number of pages/screens not specified', 'How many pages or screens should the website include?');
      }
      if (!/we['’]?ll provide|i['’]?ll send|provide the (text|images|content)/i.test(text)) {
        addMissing('responsibilities', 'Content ownership unclear', 'Who will provide the text and images for the project?');
      }
      if (!/done|complete|finished|deliverable|sign[- ]?off|approval/i.test(lower)) {
        addMissing('constraints', 'Definition of done not stated', 'What does "done" look like for you? What needs to be true to accept delivery?');
      }
      if (!/budget|[$€£₹]|\bprice\b|\bcost\b|\bpay\b/i.test(lower)) {
        addMissing('budget', 'Budget range not mentioned', 'What is your budget range for this project?');
      }

      // --- CHECKLIST TBC ---
      missing.forEach(m => {
        checklist.push({ id: `chk-tbc-${m.dimension}`, text: `Confirm ${m.dimension}`, source: 'tbc' });
      });

      // --- SCORE ---
      const resolvedDims = DIMENSIONS.filter(dim => confirmed.some(c => c.dimension === dim) && !missing.some(m => m.dimension === dim)).length;
      const score = Math.round((resolvedDims / DIMENSIONS.length) * 100);

      // Final filtering
      const finalConfirmed = confirmed.filter(c => c.verified);
      confirmed.filter(c => !c.verified).forEach(c => {
        if (!seenMissing.has(c.dimension)) {
          missing.push({ id: `m-down-${c.id}`, dimension: c.dimension, text: `Unverified: ${c.text}` });
        }
      });

      return { confirmed: finalConfirmed, unclear, missing, checklist, questions, score };
    }
  };
})();

// ==========================================
// 2. SERVER SETUP
// ==========================================
const app = express();
const PORT = process.env.PORT || 3001;

app.use(helmet());
app.use(cors({ origin: '*' }));
app.use(morgan('dev'));
app.use(express.json({ limit: '50kb' }));

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  message: { error: 'Too many requests, please try again later.' }
});
app.use('/api/analyse', limiter);

// ==========================================
// 3. ROUTES
// ==========================================
const analyseSchema = z.object({
  request: z.string().min(5, { message: "Request text is too short." }).max(10000, { message: "Request exceeds 10,000 characters." })
});

app.get('/api/health', (req, res) => {
  res.status(200).json({ status: 'healthy', service: 'BriefReady API' });
});

app.post('/api/analyse', (req, res, next) => {
  try {
    const validatedData = analyseSchema.parse(req.body);
    const result = analyseEngine.process(validatedData.request);
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ success: false, error: 'Validation Error', details: error.errors.map(e => e.message) });
    }
    next(error);
  }
});

// ==========================================
// 4. ERROR HANDLING
// ==========================================
app.use((req, res) => res.status(404).json({ success: false, error: 'Endpoint not found' }));
app.use((err, req, res, next) => {
  console.error('[Server Error]', err.stack);
  res.status(500).json({ success: false, error: 'Internal Server Error' });
});

app.listen(PORT, () => {
  console.log(`\n=========================================`);
  console.log(`🚀 BriefReady API running on port ${PORT}`);
  console.log(`=========================================\n`);
});