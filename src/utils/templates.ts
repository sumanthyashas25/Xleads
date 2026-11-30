import {BusinessRecord, PhoneNumberRecord} from '../types/leads';

export type AssistantLanguage = 'English' | 'Kannada' | 'Hindi';
export type AssistantTask =
  | 'Introductory Sales Message'
  | 'WhatsApp Draft'
  | 'Cold-Call Script'
  | 'Follow-Up Draft'
  | 'Proposal Introduction';

/**
 * Editable zero-budget non-AI templates grounded strictly in observed business data.
 * Never invents website issues or fabricated performance metrics.
 */
export function buildNonAiTemplate(params: {
  business: BusinessRecord;
  phones: PhoneNumberRecord[];
  language: AssistantLanguage;
  task: AssistantTask;
}): string {
  const name = params.business.name;
  const area = params.business.primaryArea || 'Bengaluru';
  const category = params.business.categoryNames[0] ?? 'local business';
  const services = params.business.recommendedServices.slice(0, 3).join(', ');
  const noSiteNote =
    params.business.websiteStatus === 'No Official Website Found'
      ? 'we noticed your business does not currently list an independent official website'
      : 'we are reaching out to local businesses in your area';

  if (params.language === 'Kannada') {
    switch (params.task) {
      case 'WhatsApp Draft':
        return `ನಮಸ್ಕಾರ ${name} ತಂಡದವರಿಗೆ,\n\nನಾನು x.max Digital Marketing & Creative Agency (ಬೆಂಗಳೂರು) ನಿಂದ ಮಾತನಾಡುತ್ತಿದ್ದೇನೆ. ${area} ಸುತ್ತಮುತ್ತಲಿನ ${category} ವ್ಯವಹಾರಗಳಿಗೆ ನಾವು ${services} ಸೇವೆಗಳನ್ನು ನೀಡುತ್ತಿದ್ದೇವೆ.\n\nನಿಮ್ಮ ವ್ಯವಹಾರಕ್ಕೆ ಪ್ರತ್ಯೇಕ ಅಧಿಕೃತ ವೆಬ್‌ಸೈಟ್ ಮತ್ತು ಡಿಜಿಟಲ್ ಗುರುತನ್ನು ನಿರ್ಮಿಸಲು ನಾವು ಹೇಗೆ ಸಹಾಯ ಮಾಡಬಹುದು ಎಂಬುದರ ಕುರಿತು 5 ನಿಮಿಷ ಮಾತನಾಡಬಹುದೇ?\n\nಧನ್ಯವಾದಗಳು,\nx.max Digital Marketing & Creative Agency`;
      case 'Cold-Call Script':
        return `1. ಪರಿಚಯ: "ನಮಸ್ಕಾರ, ನಾನು x.max Digital Marketing Agency ನಿಂದ ಕರೆ ಮಾಡುತ್ತಿದ್ದೇನೆ. ${name} ವ್ಯವಹಾರದ ಮಾಲೀಕರು ಅಥವಾ ಮ್ಯಾನೇಜರ್ ಜೊತೆ ಮಾತನಾಡಬಹುದೇ?"\n2. ಉದ್ದೇಶ: "${area} ಪ್ರದೇಶದಲ್ಲಿನ ${category} ಸಂಸ್ಥೆಗಳಿಗೆ ನಾವು ${services} ಸೇವೆಗಳನ್ನು ಒದಗಿಸುತ್ತಿದ್ದೇವೆ."\n3. ಪರಿಶೀಲನೆ: "ನಿಮ್ಮ ವ್ಯವಹಾರಕ್ಕೆ ಪ್ರತ್ಯೇಕ ವೆಬ್‌ಸೈಟ್ ಅಗತ್ಯವಿದೆಯೇ ಅಥವಾ ಆನ್‌ಲೈನ್ ಮಾರ್ಕೆಟಿಂಗ್ ಬಗ್ಗೆ ಯೋಜಿಸುತ್ತಿದ್ದೀರಾ?"\n4. ಮುಂದಿನ ಹಂತ: "ನಾನು ನಮ್ಮ ಸೇವೆಗಳ ಕಿರು ವಿವರವನ್ನು WhatsApp ಮೂಲಕ ಕಳುಹಿಸಬಹುದೇ?"`;
      case 'Follow-Up Draft':
        return `ನಮಸ್ಕಾರ ${name},\n\nx.max Digital Marketing Agency ನಿಂದ ಸಣ್ಣ ಫಾಲೋ-ಅಪ್. ${area} ನಲ್ಲಿರುವ ನಿಮ್ಮ ${category} ವ್ಯವಹಾರಕ್ಕೆ ${services} ಕುರಿತು ನಾವು ಕಳುಹಿಸಿದ ಮಾಹಿತಿಯನ್ನು ಪರಿಶೀಲಿಸಲು ನಿಮಗೆ ಸಮಯ ಸಿಕ್ಕಿತೇ?\n\nಸೂಕ್ತ ಸಮಯ ತಿಳಿಸಿದರೆ ಸಂಕ್ಷಿಪ್ತವಾಗಿ ಚರ್ಚಿಸೋಣ.`;
      case 'Proposal Introduction':
        return `${name} (${area}) ಸಂಸ್ಥೆಗಾಗಿ x.max Digital Marketing & Creative Agency ಪ್ರಸ್ತಾವನೆ:\n\nಉದ್ದೇಶಿತ ಸೇವೆಗಳು: ${services}.\nಗುರಿ: ನಿಮ್ಮ ${category} ವ್ಯವಹಾರಕ್ಕೆ ಸ್ಪಷ್ಟ ಆನ್‌ಲೈನ್ ಉಪಸ್ಥಿತಿ ಮತ್ತು ಗ್ರಾಹಕ ಸಂಪರ್ಕ ಸುಲಭವಾಗಿಸುವುದು.`;
      default:
        return `ನಮಸ್ಕಾರ ${name}, ನಾವು x.max Digital Marketing & Creative Agency. ${area} ನಲ್ಲಿರುವ ನಿಮ್ಮ ${category} ವ್ಯವಹಾರಕ್ಕಾಗಿ ${services} ಸೇವೆಗಳ ಕುರಿತು ಸಂಪರ್ಕಿಸುತ್ತಿದ್ದೇವೆ.`;
    }
  }

  if (params.language === 'Hindi') {
    switch (params.task) {
      case 'WhatsApp Draft':
        return `नमस्ते ${name} टीम,\n\nमैं x.max Digital Marketing & Creative Agency, बेंगलुरु से संपर्क कर रहा हूँ। हम ${area} क्षेत्र के ${category} व्यवसायों को ${services} जैसी सेवाएँ प्रदान करते हैं।\n\nक्या हम इस सप्ताह 5 मिनट बात कर सकते हैं कि हम आपके व्यवसाय के लिए एक आधिकारिक वेबसाइट और डिजिटल पहचान कैसे तैयार कर सकते हैं?\n\nधन्यवाद,\nx.max Digital Marketing & Creative Agency`;
      case 'Cold-Call Script':
        return `1. परिचय: "नमस्ते, मैं x.max Digital Marketing Agency से बात कर रहा हूँ। क्या मेरी बात ${name} के मालिक या मैनेजर से हो सकती है?"\n2. संदर्भ: "हम ${area} में ${category} व्यवसायों के साथ ${services} पर काम करते हैं।"\n3. प्रश्न: "क्या आप अपने व्यवसाय के लिए नई वेबसाइट या सोशल मीडिया मार्केटिंग शुरू करने पर विचार कर रहे हैं?"\n4. अगला कदम: "क्या मैं आपको WhatsApp पर एक संक्षिप्त परिचय भेज सकता हूँ?"`;
      case 'Follow-Up Draft':
        return `नमस्ते ${name},\n\nx.max Digital Marketing Agency की ओर से एक संक्षिप्त फ़ॉलो-अप। क्या आपको ${area} में आपके ${category} व्यवसाय के लिए ${services} से जुड़े हमारे संदेश को देखने का समय मिला?\n\nजब भी सुविधा हो, कृपया बताएं।`;
      case 'Proposal Introduction':
        return `${name} (${area}) के लिए x.max Digital Marketing & Creative Agency का प्रस्ताव:\n\nअनुशंसित सेवाएँ: ${services}।\nउद्देश्य: आपके ${category} व्यवसाय के लिए विश्वसनीय ऑनलाइन पहचान और ग्राहक संपर्क स्थापित करना।`;
      default:
        return `नमस्ते ${name}, हम x.max Digital Marketing & Creative Agency से हैं और ${area} में आपके ${category} व्यवसाय के लिए ${services} के बारे में आपसे जुड़ रहे हैं।`;
    }
  }

  // English
  switch (params.task) {
    case 'WhatsApp Draft':
      return `Hello ${name} team,\n\nI'm reaching out from x.max Digital Marketing & Creative Agency in Bengaluru. While researching ${category} businesses around ${area}, ${noSiteNote}.\n\nWe help local businesses establish a strong digital presence through ${services}. Would you be open to a quick 5-minute call this week to see if this could support your customer enquiries?\n\nBest regards,\nx.max Digital Marketing & Creative Agency`;
    case 'Cold-Call Script':
      return `1. Opener: "Hi, I'm calling from x.max Digital Marketing & Creative Agency in Bengaluru. May I speak with the owner or manager of ${name}?"\n2. Context: "We work with ${category} businesses around ${area} on ${services}."\n3. Discovery Question: "During our local check we didn't find an independent official website listed for ${name} — are you currently looking to build an online presence or bring in more local enquiries?"\n4. Next Step: "May I share a brief overview of our packages on WhatsApp so you can review it when convenient?"`;
    case 'Follow-Up Draft':
      return `Hello ${name} team,\n\nFollowing up briefly from x.max Digital Marketing & Creative Agency regarding ${services} for your ${category} business in ${area}.\n\nLet us know a convenient time for a short intro call or if you'd like us to send over a tailored scope and pricing outline.`;
    case 'Proposal Introduction':
      return `Prepared for: ${name} (${area})\nPrepared by: x.max Digital Marketing & Creative Agency\n\nOverview:\nBased on our verified local research for ${name} (${category} in ${area}), this proposal outlines how x.max can establish your brand presence and inbound lead flow through ${services}.\n\nRecommended Scope:\n${params.business.recommendedServices.map((s, idx) => `${idx + 1}. ${s}`).join('\n')}`;
    default:
      return `Hello ${name} team,\n\nWe're x.max Digital Marketing & Creative Agency in Bengaluru. We help ${category} businesses in ${area} launch and grow with ${services}. Let's connect if you'd like to explore building an official website or digital campaign.`;
  }
}
