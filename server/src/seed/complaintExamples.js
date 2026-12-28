import mongoose from 'mongoose';
import Issue from '../modules/issues/issue.model.js';
import IssueUpdate from '../modules/issues/issueUpdate.model.js';
import User from '../modules/users/user.model.js';
import { getImportanceThresholds } from '../modules/wallet/wallet.service.js';

const examples = [
  {
    exampleKey: 'exam-fee', category: 'EDUCATION_ADMIN', topic: 'Examination office', topicHi: 'परीक्षा कार्यालय',
    title: 'I paid my exam fee but the portal still shows it as due',
    titleHi: 'परीक्षा शुल्क भरने के बाद भी पोर्टल पर बकाया दिख रहा है',
    description: 'I paid five days ago and downloaded the receipt. The exam form still asks me to pay again before I can choose my subjects. Registration closes on Friday.',
    descriptionHi: 'मैंने पाँच दिन पहले शुल्क भरकर रसीद डाउनलोड कर ली थी। विषय चुनने से पहले परीक्षा फॉर्म दोबारा भुगतान माँग रहा है। पंजीकरण शुक्रवार को बंद हो जाएगा।',
    desiredOutcome: 'Please match the receipt to my form and let me register without paying twice.',
    desiredOutcomeHi: 'कृपया रसीद का मिलान मेरे फॉर्म से करें और दोबारा शुल्क लिए बिना पंजीकरण की सुविधा दें।',
  },
  {
    exampleKey: 'scholarship-payment', category: 'SCHOLARSHIPS_BENEFITS', topic: 'Scholarship payments', topicHi: 'छात्रवृत्ति का भुगतान',
    title: 'My scholarship was approved six weeks ago but the payment is pending',
    titleHi: 'छात्रवृत्ति छह हफ़्ते पहले मंज़ूर हुई, भुगतान अब भी बाकी है',
    description: 'The portal shows that both the college and the department approved my renewal. There is no payment date or request for more documents. My next hostel fee is due this month.',
    descriptionHi: 'पोर्टल पर कॉलेज और विभाग दोनों ने नवीनीकरण मंज़ूर कर दिया है। न भुगतान की तारीख दिखती है, न किसी और दस्तावेज़ की माँग। इस महीने छात्रावास का शुल्क भरना है।',
    desiredOutcome: 'Please confirm when the payment is expected and tell me if I need to correct anything.',
    desiredOutcomeHi: 'कृपया भुगतान की संभावित तारीख बताएँ और यह भी बताएँ कि मुझे कोई सुधार करना है या नहीं।',
  },
  {
    exampleKey: 'certificate-correction', category: 'GOVERNMENT_SERVICES', topic: 'Residence certificates', topicHi: 'निवास प्रमाणपत्र',
    title: 'I can’t correct the address on my returned application',
    titleHi: 'वापस भेजे गए आवेदन में पता नहीं बदल पा रहा हूँ',
    description: 'The office returned my residence certificate application and asked me to correct the street name. I can upload a new document, but the address field is locked. The portal will not let me resubmit.',
    descriptionHi: 'कार्यालय ने निवास प्रमाणपत्र का आवेदन सड़क का नाम सुधारने के लिए लौटाया है। नया दस्तावेज़ अपलोड कर सकता हूँ, लेकिन पते का खंड बंद है। पोर्टल आवेदन दोबारा जमा नहीं करने दे रहा है।',
    desiredOutcome: 'Please unlock the address field so I can correct the existing application and keep its original submission date.',
    desiredOutcomeHi: 'कृपया पते के खंड में बदलाव की सुविधा दें ताकि मैं उसी आवेदन में सुधार कर सकूँ और जमा करने की मूल तारीख बनी रहे।',
  },
  {
    exampleKey: 'bus-pass', category: 'PUBLIC_POLICY', topic: 'Student bus passes', topicHi: 'छात्र बस पास',
    title: 'Bus pass renewal hours clash with college classes',
    titleHi: 'बस पास के नवीनीकरण का समय कॉलेज की कक्षाओं से टकराता है',
    description: 'Students have to visit the counter in person on a weekday morning to renew a monthly pass. Our practical classes run through those hours. Missing a class also means missing the lab assessment.',
    descriptionHi: 'मासिक बस पास का नवीनीकरण कराने के लिए छात्रों को कामकाजी दिन में सुबह काउंटर पर जाना पड़ता है। उसी समय हमारी प्रयोगशाला की कक्षाएँ होती हैं। कक्षा छूटने पर मूल्यांकन भी छूट जाता है।',
    desiredOutcome: 'Please offer one Saturday session each month or let students renew online using a valid college ID.',
    desiredOutcomeHi: 'कृपया हर महीने एक शनिवार को काउंटर खोलें या कॉलेज के वैध पहचान पत्र से ऑनलाइन नवीनीकरण की सुविधा दें।',
  },
];

// Only these reviewed examples may appear in the separate, read-only section.
// Never update existing submissions or create support, campaign or delivery jobs.
export async function provisionComplaintExamples() {
  const thresholds = await getImportanceThresholds(true);
  return mongoose.connection.transaction(async session => {
    const reporters = await User.find({ isPractice: true, role: 'CONSUMER', isActive: true })
      .sort({ _id: 1 }).select('_id').session(session);
    if (reporters.length !== 2) throw new Error('Expected two active practice consumers.');
    let created = 0;
    for (const [i, example] of examples.entries()) {
      const idempotencyKey = 'example:' + example.exampleKey;
      if (await IssueUpdate.exists({ idempotencyKey }).session(session)) continue;
      const reporterId = reporters[i % reporters.length]._id;
      const [issue] = await Issue.create([{
        ...example, reporterId, scope: 'GENERAL', isSample: true, allowSocial: false, outreachDemo: true,
        importance: 'SMALL', thresholdTarget: thresholds.SMALL,
      }], { session });
      await IssueUpdate.create([{
        issueId: issue._id, idempotencyKey, toStatus: 'ACTIVE', actorId: reporterId, actorRole: 'CONSUMER',
      }], { session });
      created++;
    }
    return created;
  });
}
