/* =====================================================================
   Chat settings per role.
   Messages go to POST /api/chat; services come from backend/chatbot.py (SERVICES).
   ===================================================================== */

export const CHAT_CONFIG = {
  // Visitor: home and login pages
  visitor: {
    enabled: true,
    title: { ar: 'مساعد قطرة حياة', en: 'Drop of Life assistant' },
    subtitle: { ar: 'نجاوبك عن التبرع والتسجيل', en: 'Donation & sign-up questions' },
    welcome: { ar: 'أهلًا فيك 🤍 أنا مساعد قطرة حياة. وش تحب تعرف؟', en: "Hi 🤍 I'm the Drop of Life assistant. What would you like to know?" },
  },
  donor: {
    enabled: true,
    title: { ar: 'مساعد المتبرع', en: 'Donor assistant' },
    subtitle: { ar: 'أهليتك ومواعيدك والنداءات', en: 'Eligibility, bookings & calls' },
    welcome: { ar: 'هلا {name} 🤍 أقدر أقول لك متى تقدر تتبرع، ووين موعدك، ومين يحتاجك.', en: 'Hi {name} 🤍 I can tell you when you can donate, your booking, and who needs you.' },
  },
  bank: {
    enabled: true,
    title: { ar: 'مساعد بنك الدم', en: 'Blood bank assistant' },
    subtitle: { ar: 'المخزون والتنبؤ والطلبات', en: 'Stock, forecast & requests' },
    welcome: { ar: 'هلا 👋 هذا ملخص سريع لـ {name} بضغطة زر:', en: 'Hi 👋 quick answers for {name}:' },
  },
  hospital: {
    enabled: true,
    title: { ar: 'مساعد المستشفى', en: 'Hospital assistant' },
    subtitle: { ar: 'طلبات الدم ومتابعتها', en: 'Blood requests & tracking' },
    welcome: { ar: 'هلا 👋 أقدر أتابع لك طلبات {name} وأشرح لك طريقة الطلب والأولويات.', en: 'Hi 👋 I can track {name} requests and explain how to order blood.' },
  },
};

// One-time hint per session
export const NUDGE = { ar: 'عندك سؤال؟ أنا هنا 🤍', en: 'Got a question? 🤍' };
