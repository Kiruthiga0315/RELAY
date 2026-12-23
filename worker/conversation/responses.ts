import type { Action, Locale, Reason } from './contracts'

const voiceAllowed = ['Your permission for a voice call is recorded.', 'वॉइस कॉल की आपकी अनुमति दर्ज है।', 'Voice call ki aapki permission darj hai.', 'குரல் அழைப்புக்கான உங்கள் அனுமதி பதிவு செய்யப்பட்டது.'] as const
const noCalls = ['Your no-call preference is saved.', 'कॉल न करने की प्राथमिकता दर्ज कर ली गई।', 'Call na karne ki preference save ho gayi.', 'அழைப்பு வேண்டாம் என்ற விருப்பம் சேமிக்கப்பட்டது.'] as const

const phrases = {
  unreachable: ['Delivery could not be completed. What date and time slot work for you?', 'डिलीवरी पूरी नहीं हो सकी। कौन-सी तारीख और समय ठीक रहेगा?', 'Delivery poori nahi hui. Kaunsi date aur slot theek rahega?', 'டெலிவரி நிறைவடையவில்லை. எந்த தேதியும் நேரமும் உங்களுக்கு வசதி?'],
  address_issue: ['Please check the delivery address. If it needs correction, send the address, landmark, city and PIN.', 'कृपया डिलीवरी का पता जाँचें। सुधार के लिए पता, नज़दीकी पहचान, शहर और पिन भेजें।', 'Delivery address check karein. Correction ke liye address, landmark, city aur PIN bhejein.', 'டெலிவரி முகவரியைச் சரிபார்க்கவும். திருத்தம் தேவைப்பட்டால் முகவரி, அடையாளம், நகரம், அஞ்சல் குறியீட்டை அனுப்பவும்.'],
  cod_not_ready: ['You can request prepaid or choose another delivery slot. Which would you prefer?', 'आप प्रीपेड का अनुरोध कर सकते हैं या दूसरा समय चुन सकते हैं। क्या पसंद है?', 'Aap prepaid request kar sakte hain ya doosra slot chun sakte hain. Kya pasand hai?', 'முன்பணம் செலுத்தக் கோரலாம் அல்லது வேறு நேரம் தேர்வு செய்யலாம். எதை விரும்புகிறீர்கள்?'],
  refused: ['Do you still want the parcel, or would you like it returned?', 'क्या आप अब भी पार्सल चाहते हैं या इसे लौटाना चाहते हैं?', 'Parcel ab bhi chahiye ya wapas bhejna hai?', 'பார்சல் இன்னும் வேண்டுமா, அல்லது திருப்பி அனுப்ப வேண்டுமா?'],
  other: ['How can we help with this delivery? You can ask for a new slot, correct the address, or raise a concern.', 'इस डिलीवरी में कैसे मदद करें? नया समय, पता सुधार या कोई समस्या बता सकते हैं।', 'Is delivery mein kaise madad karein? Naya slot, address correction ya koi dikkat bata sakte hain.', 'இந்த டெலிவரியில் எப்படி உதவலாம்? புதிய நேரம், முகவரி திருத்தம் அல்லது சிக்கலைத் தெரிவிக்கலாம்.'],
  date: ['Which delivery date works for you?', 'कौन-सी तारीख ठीक रहेगी?', 'Kaunsi delivery date theek rahegi?', 'எந்த டெலிவரி தேதி உங்களுக்கு வசதி?'],
  badDate: ['Choose today or one of the next three days, excluding Sunday.', 'आज से अगले तीन दिनों के बीच की तारीख चुनें। रविवार उपलब्ध नहीं है।', 'Aaj se agle teen din tak ki date chunein. Sunday available nahi hai.', 'இன்று முதல் அடுத்த மூன்று நாட்களுக்குள் ஞாயிற்றுக்கிழமை தவிர்த்து ஒரு தேதியைத் தேர்வு செய்யவும்.'],
  slot: ['Choose morning, afternoon or evening.', 'सुबह, दोपहर या शाम चुनें।', 'Morning, afternoon ya evening chunein.', 'காலை, பிற்பகல் அல்லது மாலை தேர்வு செய்யவும்.'],
  address: ['Send all four fields as Line1: …; Landmark: …; City: …; PIN: … (six digits).', 'चारों जानकारी भेजें: Line1: …; Landmark: …; City: …; PIN: … (छह अंक)।', 'Chaaron fields bhejein: Line1: …; Landmark: …; City: …; PIN: … (six digits).', 'நான்கு விவரங்களையும் அனுப்பவும்: Line1: …; Landmark: …; City: …; PIN: … (ஆறு இலக்கம்).'],
  pin: ['I could not verify serviceability for this PIN. Check the PIN or ask for help.', 'इस पिन पर डिलीवरी की पुष्टि नहीं हो सकी। पिन जाँचें या मदद माँगें।', 'Is PIN ki serviceability verify nahi hui. PIN check karein ya madad maangein.', 'இந்த அஞ்சல் குறியீட்டில் டெலிவரி சேவையைச் சரிபார்க்க முடியவில்லை. குறியீட்டைச் சரிபார்க்கவும் அல்லது உதவி கேட்கவும்.'],
  confirmDate: ['Confirm this delivery request?', 'क्या इस डिलीवरी अनुरोध की पुष्टि करें?', 'Is delivery request ko confirm karein?', 'இந்த டெலிவரி கோரிக்கையை உறுதிப்படுத்துகிறீர்களா?'],
  confirmAddress: ['Please confirm this exact address correction.', 'कृपया इसी पते के सुधार की पुष्टि करें।', 'Isi address correction ko confirm karein.', 'இந்த முகவரி திருத்தத்தை உறுதிப்படுத்தவும்.'],
  confirmPayment: ['Switch this delivery to prepaid? This changes the payment mode only.', 'इस डिलीवरी को प्रीपेड करें? इससे केवल भुगतान का तरीका बदलेगा।', 'Is delivery ko prepaid karein? Sirf payment mode badlega.', 'இந்த டெலிவரியை முன்பண முறைக்கு மாற்றவா? பணம் செலுத்தும் முறை மட்டும் மாறும்.'],
  confirmRto: ['Please confirm that you refuse this parcel and want it returned.', 'कृपया पुष्टि करें कि आप यह पार्सल नहीं चाहते और इसे लौटाना चाहते हैं।', 'Confirm karein ki aap parcel nahi chahte aur ise wapas bhejna hai.', 'இந்த பார்சல் வேண்டாம் என்றும் அதைத் திருப்பி அனுப்ப வேண்டும் என்றும் உறுதிப்படுத்தவும்.'],
  clarify: ['Please tell me what you want to change, or ask for help.', 'बताएँ कि क्या बदलना है, या मदद माँगें।', 'Batayein kya badalna hai, ya madad maangein.', 'எதை மாற்ற வேண்டும் என்று தெரிவிக்கவும் அல்லது உதவி கேட்கவும்.'],
  rejected: ['The proposal was discarded. What would you like instead?', 'प्रस्ताव हटा दिया गया। इसके बजाय आप क्या चाहेंगे?', 'Proposal hata diya. Iske badle kya chahiye?', 'முன்மொழிவு நீக்கப்பட்டது. இதற்குப் பதிலாக என்ன விரும்புகிறீர்கள்?'],
  stale: ['That confirmation is no longer current. Review the latest proposal or ask for help.', 'वह पुष्टि अब मान्य नहीं है। नया प्रस्ताव देखें या मदद माँगें।', 'Woh confirmation ab valid nahi hai. Naya proposal dekhein ya madad maangein.', 'அந்த உறுதிப்படுத்தல் இப்போது செல்லாது. புதிய முன்மொழிவைப் பார்க்கவும் அல்லது உதவி கேட்கவும்.'],
  dispute: ['I have marked the order dispute for human review.', 'ऑर्डर विवाद मानव समीक्षा के लिए दर्ज है।', 'Order dispute human review ke liye darj hai.', 'ஆர்டர் தொடர்பான மறுப்பு மனித ஆய்வுக்காகப் பதிவு செய்யப்பட்டது.'],
  human: ['This needs human review.', 'इसके लिए मानव समीक्षा की ज़रूरत है।', 'Iske liye human review chahiye.', 'இதற்கு மனித ஆய்வு தேவை.'],
  unavailable: ['Delivery eligibility could not be verified. Please ask for help.', 'डिलीवरी की पात्रता की पुष्टि नहीं हो सकी। कृपया मदद माँगें।', 'Delivery eligibility verify nahi hui. Madad maangein.', 'டெலிவரி தகுதியைச் சரிபார்க்க முடியவில்லை. உதவி கேட்கவும்.'],
  alreadyPrepaid: ['The delivery is already marked prepaid. Payment remains unconfirmed.', 'डिलीवरी पहले से प्रीपेड है। भुगतान की पुष्टि नहीं है।', 'Delivery pehle se prepaid hai. Payment confirm nahi hai.', 'டெலிவரி ஏற்கெனவே முன்பண முறையில் உள்ளது. பணம் செலுத்தியது உறுதியாகவில்லை.'],
  noCalls,
  voiceAllowedText: voiceAllowed,
  voiceAllowedChoice: voiceAllowed,
  voiceSuppressedText: noCalls,
  voiceSuppressedChoice: noCalls,
  reminder: ['Would you like help with this delivery? Please reply if so.', 'क्या इस डिलीवरी में मदद चाहिए? कृपया जवाब दें।', 'Is delivery mein madad chahiye? Kripya reply karein.', 'இந்த டெலிவரிக்கு உதவி தேவையா? தேவைப்பட்டால் பதிலளிக்கவும்.'],
  noReply: ['No reply was received. This case needs human review.', 'जवाब नहीं मिला। मामला मानव समीक्षा के लिए है।', 'Reply nahi mila. Case human review ke liye hai.', 'பதில் கிடைக்கவில்லை. இந்த விவகாரத்திற்கு மனித ஆய்வு தேவை.'],
  abuse: ['We are ending this automated conversation. A person can review the delivery issue.', 'यह स्वचालित बातचीत समाप्त हो रही है। डिलीवरी की समस्या की मानव समीक्षा हो सकती है।', 'Automated conversation band ho rahi hai. Delivery issue human review mein ja sakta hai.', 'இந்தத் தானியங்கி உரையாடல் முடிகிறது. டெலிவரி சிக்கலை ஒருவர் ஆய்வு செய்யலாம்.'],
  processing: ['The confirmed request was accepted for processing. Check the latest status for its outcome.', 'पुष्ट अनुरोध स्वीकार किया गया। परिणाम के लिए नई स्थिति देखें।', 'Confirmed request processing ke liye accept hui. Result ke liye latest status dekhein.', 'உறுதிப்படுத்திய கோரிக்கை செயலாக்க ஏற்கப்பட்டது. முடிவுக்கு சமீபத்திய நிலையைப் பார்க்கவும்.'],
  pending: ['The provider responded. Independent verification is pending.', 'प्रदाता ने जवाब दिया। स्वतंत्र सत्यापन बाकी है।', 'Provider ne reply diya. Independent verification pending hai.', 'வழங்குநர் பதிலளித்தார். தனிச் சரிபார்ப்பு நிலுவையில் உள்ளது.'],
  uncertain: ['The provider outcome is uncertain and needs review.', 'प्रदाता का परिणाम अनिश्चित है। समीक्षा की ज़रूरत है।', 'Provider outcome uncertain hai. Review chahiye.', 'வழங்குநரின் முடிவு உறுதியாகவில்லை. ஆய்வு தேவை.'],
  observed: ['The provider state matches the request. We could not attribute the change to this command.', 'प्रदाता की स्थिति अनुरोध से मेल खाती है। इस आदेश से बदलाव हुआ, इसकी पुष्टि नहीं है।', 'Provider state request se milti hai. Is command se change hua, yeh confirm nahi hai.', 'வழங்குநரின் நிலை கோரிக்கையுடன் பொருந்துகிறது. இந்த கட்டளையால் மாற்றம் ஏற்பட்டது என உறுதிப்படுத்த முடியவில்லை.'],
  cancelled: ['The request was stopped before dispatch.', 'अनुरोध भेजने से पहले रोका गया।', 'Request dispatch se pehle rok di gayi.', 'கோரிக்கை அனுப்புவதற்கு முன்பே நிறுத்தப்பட்டது.'],
  verifiedDate: ['The provider verified the new delivery appointment.', 'प्रदाता ने डिलीवरी का नया समय सत्यापित किया।', 'Provider ne nayi delivery appointment verify ki.', 'புதிய டெலிவரி நேரத்தை வழங்குநர் உறுதிப்படுத்தினார்.'],
  verifiedAddress: ['The provider verified the updated delivery address.', 'प्रदाता ने बदला हुआ डिलीवरी पता सत्यापित किया।', 'Provider ne updated delivery address verify kiya.', 'திருத்திய டெலிவரி முகவரியை வழங்குநர் உறுதிப்படுத்தினார்.'],
  verifiedPayment: ['The provider verified prepaid mode. Payment remains unconfirmed.', 'प्रदाता ने प्रीपेड तरीका सत्यापित किया। भुगतान की पुष्टि नहीं है।', 'Provider ne prepaid mode verify kiya. Payment abhi confirm nahi hai.', 'முன்பண முறையை வழங்குநர் உறுதிப்படுத்தினார். பணம் செலுத்தியது உறுதியாகவில்லை.'],
  verifiedRto: ['The provider verified the return request.', 'प्रदाता ने वापसी अनुरोध सत्यापित किया।', 'Provider ne return request verify ki.', 'திருப்பி அனுப்பும் கோரிக்கையை வழங்குநர் உறுதிப்படுத்தினார்.'],
} as const
export type Reply = keyof typeof phrases
const localeIndex = { en: 0, hi: 1, hinglish: 2, ta: 3 } as const
const slots = {
  morning: ['morning', 'सुबह', 'subah', 'காலை'],
  afternoon: ['afternoon', 'दोपहर', 'dopahar', 'பிற்பகல்'],
  evening: ['evening', 'शाम', 'shaam', 'மாலை'],
} as const

export function render(locale: Locale, reply: Reply) { return phrases[reply][localeIndex[locale]] }
export function slotLabel(locale: Locale, slot: keyof typeof slots) { return slots[slot][localeIndex[locale]] }
export function opening(reason: Reason): Reply { return reason }
export function commandReply(status: string, kind: Action): Reply {
  switch (status) {
    case 'READY': case 'DISPATCHING': return 'processing'
    case 'RESPONSE_UNVERIFIED': return 'pending'
    case 'WRITE_UNCERTAIN': return 'uncertain'
    case 'OBSERVED': return 'observed'
    case 'CANCELLED_BEFORE_DISPATCH': return 'cancelled'
    case 'VERIFIED': return { reattempt: 'verifiedDate', address: 'verifiedAddress', paymentMode: 'verifiedPayment', rto: 'verifiedRto' }[kind] as Reply
    default: return 'human'
  }
}
