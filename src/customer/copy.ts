import type { Choice, Locale, Slot } from './api'

const labels = {
  title: ['Delivery assistant', 'डिलीवरी सहायता', 'Delivery help', 'டெலிவரி உதவி'],
  delivery: ['Delivery support', 'डिलीवरी सहयोग', 'Delivery support', 'டெலிவரி சேவை'],
  summary: ['Your shipment', 'आपका पार्सल', 'Aapka parcel', 'உங்கள் பார்சல்'],
  demo: ['Synthetic demo', 'परीक्षण डेमो', 'Synthetic demo', 'சோதனை மாதிரி'],
  language: ['Language', 'भाषा', 'Bhasha', 'மொழி'],
  preferences: ['Contact preferences', 'संपर्क प्राथमिकताएँ', 'Contact preferences', 'தொடர்பு விருப்பங்கள்'],
  timeZone: ['Indian Standard Time', 'भारतीय मानक समय', 'India ka samay', 'இந்திய நேரம்'],
  history: ['Conversation', 'बातचीत', 'Baatcheet', 'உரையாடல்'],
  write: ['Write a message', 'संदेश लिखें', 'Message likhein', 'செய்தி எழுதுங்கள்'],
  send: ['Send message', 'संदेश भेजें', 'Message bhejein', 'செய்தியை அனுப்பவும்'],
  actions: ['Recovery options', 'डिलीवरी विकल्प', 'Delivery options', 'டெலிவரி விருப்பங்கள்'],
  chooseDate: ['Choose a delivery date', 'डिलीवरी की तारीख चुनें', 'Delivery ki date chunein', 'டெலிவரி தேதியைத் தேர்ந்தெடுக்கவும்'],
  chooseSlot: ['Choose a delivery slot', 'डिलीवरी का समय चुनें', 'Delivery ka slot chunein', 'டெலிவரி நேரத்தைத் தேர்ந்தெடுக்கவும்'],
  today: ['Today', 'आज', 'Aaj', 'இன்று'],
  tomorrow: ['Tomorrow', 'कल', 'Kal', 'நாளை'],
  confirmHeading: ['Review your request', 'अपना अनुरोध देखें', 'Apni request check karein', 'உங்கள் கோரிக்கையைச் சரிபார்க்கவும்'],
  change: ['Change details', 'विवरण बदलें', 'Details badlein', 'விவரங்களை மாற்றவும்'],
  address: ['Delivery address', 'डिलीवरी का पता', 'Delivery ka address', 'டெலிவரி முகவரி'],
  line1: ['House or flat and street', 'मकान या फ़्लैट और सड़क', 'House ya flat aur street', 'வீடு அல்லது குடியிருப்பு, தெரு'],
  landmark: ['Landmark', 'नज़दीकी पहचान', 'Landmark', 'அருகிலுள்ள அடையாளம்'],
  city: ['City', 'शहर', 'Shehar', 'நகரம்'],
  pincode: ['PIN code', 'पिन कोड', 'PIN code', 'அஞ்சல் குறியீடு'],
  checkAddress: ['Review this address', 'इस पते की जाँच करें', 'Yeh address check karein', 'இந்த முகவரியைச் சரிபார்க்கவும்'],
  required: ['Enter this field.', 'इस फ़ील्ड को भरें।', 'Yeh field bharein.', 'இந்தப் புலத்தை நிரப்பவும்.'],
  invalidPin: ['Enter a six-digit PIN code.', 'छह अंकों का पिन कोड डालें।', 'Chhe ankon ka PIN code daalein.', 'ஆறு இலக்க அஞ்சல் குறியீட்டை உள்ளிடவும்.'],
  pinUnknown: ['PIN serviceability is unknown. Human review is needed.', 'पिन की सेवा उपलब्धता की पुष्टि नहीं हुई। मानव समीक्षा आवश्यक है।', 'PIN ki serviceability pata nahi chali. Human review chahiye.', 'அஞ்சல் குறியீட்டிற்கான சேவை தெரியவில்லை. மனித ஆய்வு தேவை.'],
  cashOnDelivery: ['Current mode · Cash on delivery', 'वर्तमान विकल्प · डिलीवरी पर नकद', 'Abhi ka mode · Cash on delivery', 'தற்போதைய முறை · டெலிவரியில் பணம்'],
  submitting: ['Sending…', 'भेज रहे हैं…', 'Bhej rahe hain…', 'அனுப்பப்படுகிறது…'],
  retry: ['Retry message', 'फिर भेजें', 'Dobara bhejein', 'மீண்டும் அனுப்பவும்'],
  refresh: ['Refresh conversation', 'बातचीत फिर लोड करें', 'Chat refresh karein', 'உரையாடலைப் புதுப்பிக்கவும்'],
  offline: ['Connection interrupted. Your draft is still here.', 'कनेक्शन टूट गया। आपका संदेश यहीं है।', 'Connection toot gaya. Draft yahin hai.', 'இணைப்பு துண்டிக்கப்பட்டது. வரைவு இங்கே உள்ளது.'],
  stale: ['The conversation changed. Review the latest details.', 'बातचीत बदल गई है। नया विवरण देखें।', 'Chat badal gayi hai. Nayi details dekhein.', 'உரையாடல் மாறிவிட்டது. சமீபத்திய விவரங்களைப் பார்க்கவும்.'],
  receiptUnknown: ['Message delivery could not be confirmed.', 'संदेश भेजे जाने की पुष्टि नहीं हुई।', 'Message ki delivery confirm nahi hai.', 'செய்தி அனுப்பப்பட்டதா என உறுதிப்படுத்த முடியவில்லை.'],
  receiptAccepted: ['Message accepted by RELAY.', 'RELAY ने संदेश स्वीकार किया।', 'RELAY ne message accept kiya.', 'RELAY செய்தியை ஏற்றது.'],
  receiptRejected: ['Message was not accepted.', 'संदेश स्वीकार नहीं हुआ।', 'Message accept nahi hua.', 'செய்தி ஏற்கப்படவில்லை.'],
  noContact: ['Contact stopped', 'संपर्क बंद है', 'Contact band hai', 'தொடர்பு நிறுத்தப்பட்டது'],
  human: ['Human assistance', 'मानव सहायता', 'Human help', 'மனித உதவி'],
  ended: ['Recovery window closed', 'डिलीवरी सहायता की अवधि समाप्त', 'Recovery window band hai', 'டெலிவரி உதவி நேரம் முடிந்தது'],
  empty: ['Open your authorized delivery session to continue.', 'जारी रखने के लिए अपना अधिकृत डिलीवरी सत्र खोलें।', 'Jaari rakhne ke liye apna delivery session kholein.', 'தொடர உங்கள் அங்கீகரிக்கப்பட்ட டெலிவரி அமர்வைத் திறக்கவும்.'],
  loading: ['Opening conversation…', 'बातचीत खोल रहे हैं…', 'Chat khol rahe hain…', 'உரையாடல் திறக்கப்படுகிறது…'],
  consentNote: ['Voice permission records your preference only.', 'कॉल की अनुमति केवल आपकी प्राथमिकता दर्ज करती है।', 'Voice permission sirf preference save karti hai.', 'அழைப்பு அனுமதி உங்கள் விருப்பத்தை மட்டும் பதிவு செய்கிறது.'],
  close: ['Close', 'बंद करें', 'Band karein', 'மூடு'],
  skip: ['Skip to conversation', 'बातचीत पर जाएँ', 'Chat par jaayein', 'உரையாடலுக்குச் செல்லவும்'],
  status: ['Request status', 'अनुरोध की स्थिति', 'Request ka status', 'கோரிக்கை நிலை'],
  noCalls: ['Voice calls off', 'कॉल बंद हैं', 'Voice calls band hain', 'குரல் அழைப்புகள் நிறுத்தப்பட்டன'],
  callsAllowed: ['Voice permission recorded', 'कॉल की अनुमति दर्ज है', 'Voice permission save hai', 'அழைப்பு அனுமதி பதிவு செய்யப்பட்டது'],
  pickAnother: ['Choose a different date', 'दूसरी तारीख चुनें', 'Doosri date chunein', 'வேறு தேதியைத் தேர்ந்தெடுக்கவும்'],
} as const

const choices: Record<Choice, readonly [string,string,string,string]> = {
  reschedule: ['Reschedule delivery','डिलीवरी फिर तय करें','Delivery reschedule karein','டெலிவரி தேதியை மாற்றவும்'],
  address: ['Correct address','पता सुधारें','Address badlein','முகவரியைத் திருத்தவும்'],
  prepaid: ['Switch to prepaid','प्रीपेड करें','Prepaid par switch karein','முன்பண முறைக்கு மாற்றவும்'],
  refuse: ['Refuse this parcel','पार्सल लेने से मना करें','Parcel lene se mana karein','பார்சலை மறுக்கவும்'],
  confirm: ['Confirm request','अनुरोध की पुष्टि करें','Request confirm karein','கோரிக்கையை உறுதிப்படுத்தவும்'],
  reject: ['Decline request','अनुरोध अस्वीकार करें','Request decline karein','கோரிக்கையை நிராகரிக்கவும்'],
  no_contact: ['Stop all contact','सभी संपर्क बंद करें','Saara contact band karein','அனைத்துத் தொடர்பையும் நிறுத்தவும்'],
  no_calls: ['Do not call me','मुझे कॉल न करें','Mujhe call mat karein','என்னை அழைக்க வேண்டாம்'],
  allow_voice_call: ['Allow voice calls','कॉल की अनुमति दें','Voice calls allow karein','குரல் அழைப்பை அனுமதிக்கவும்'],
  help: ['Ask for human help','मानव सहायता लें','Human help lein','மனித உதவியைக் கேட்கவும்'],
}

const statuses: Record<string, readonly [string,string,string,string]> = {
  new: ['Delivery needs attention','डिलीवरी पर ध्यान दें','Delivery par dhyan dein','டெலிவரிக்கு கவனம் தேவை'],
  contacted: ['Delivery needs attention','डिलीवरी पर ध्यान दें','Delivery par dhyan dein','டெலிவரிக்கு கவனம் தேவை'],
  collecting: ['Collecting details','विवरण जुटा रहे हैं','Details jama ho rahi hain','விவரங்கள் சேகரிக்கப்படுகின்றன'],
  awaiting_confirmation: ['Awaiting your confirmation','आपकी पुष्टि की प्रतीक्षा है','Aapki confirmation chahiye','உங்கள் உறுதிப்படுத்தல் தேவை'],
  closed_no_reply: ['Recovery window closed','डिलीवरी सहायता की अवधि समाप्त','Recovery window band hai','டெலிவரி உதவி நேரம் முடிந்தது'],
  READY: ['Accepted for processing','प्रोसेसिंग के लिए स्वीकार','Processing ke liye accept','செயலாக்க ஏற்கப்பட்டது'],
  DISPATCHING: ['Request processing','अनुरोध प्रोसेस हो रहा है','Request process ho rahi hai','கோரிக்கை செயலாக்கத்தில் உள்ளது'],
  RESPONSE_UNVERIFIED: ['Provider verification pending','प्रदाता सत्यापन लंबित','Provider verification baaki hai','வழங்குநர் சரிபார்ப்பு நிலுவையில் உள்ளது'],
  WRITE_UNCERTAIN: ['Provider outcome uncertain','प्रदाता का परिणाम अनिश्चित','Provider outcome uncertain hai','வழங்குநரின் முடிவு உறுதியாகவில்லை'],
  OBSERVED: ['Provider change observed','प्रदाता की स्थिति में बदलाव दिखा','Provider state mein change dikha','வழங்குநர் நிலை மாற்றம் காணப்பட்டது'],
  VERIFIED: ['Provider verified request','प्रदाता ने अनुरोध सत्यापित किया','Provider ne request verify ki','வழங்குநர் கோரிக்கையை உறுதிப்படுத்தினார்'],
  NEEDS_HUMAN: ['Human review needed','मानव समीक्षा आवश्यक','Human review chahiye','மனித ஆய்வு தேவை'],
  CANCELLED_BEFORE_DISPATCH: ['Cancelled before dispatch','भेजने से पहले रद्द','Dispatch se pehle cancel','அனுப்பும் முன் ரத்து செய்யப்பட்டது'],
}

const slots: Record<Slot, readonly [string,string,string,string]> = {
  morning: ['Morning','सुबह','Subah','காலை'],
  afternoon: ['Afternoon','दोपहर','Dopahar','பிற்பகல்'],
  evening: ['Evening','शाम','Shaam','மாலை'],
}
const idx = { en: 0, hi: 1, hinglish: 2, ta: 3 }
export const languageTag = { en: 'en-IN', hi: 'hi-IN', hinglish: 'hi-Latn-IN', ta: 'ta-IN' }
export const translate = (locale: Locale, key: keyof typeof labels) => labels[key][idx[locale]]
export const choiceText = (locale: Locale, key: Choice) => choices[key][idx[locale]]
export const statusText = (locale: Locale, key: string) => (statuses[key] ?? statuses.NEEDS_HUMAN)[idx[locale]]
export const slotText = (locale: Locale, slot: Slot) => slots[slot][idx[locale]]
