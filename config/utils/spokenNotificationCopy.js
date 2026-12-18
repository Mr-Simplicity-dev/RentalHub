const COPY = {
  rent_savings_due_reminder: {
    en: {title:'Rent-Savings Contribution Due Reminder',message:'Your rent-savings contribution is due soon. Open your savings plan in Amana RentalHub for details.'},
    ha: {title:'Tunatarwar ajiyar haya',message:'Lokacin biyan kuɗin ajiyar haya ya kusa. Buɗe tsarin ajiyarka a Amana RentalHub don ganin bayanai.'},
    ig: {title:'Ncheta ego nchekwa ụlọ',message:'Oge ịkwụ ego nchekwa ụlọ gị eruola nso. Mepee atụmatụ nchekwa gị na Amana RentalHub ka ị hụ nkọwa.'},
    yo: {title:'Ìránnilétí owó ìfipamọ́ ilé',message:'Àkókò láti san owó ìfipamọ́ ilé rẹ ti sún mọ́lé. Ṣí ètò ìfipamọ́ rẹ nínú Amana RentalHub fún àlàyé.'},
  },
  rent_payment_success: {
    en: {title:'Rent Payment Successful',message:'Your rent payment was successful. You can view the receipt details in the app.'},
    ha: {title:'An biya kuɗin haya',message:'An karɓi kuɗin hayarka cikin nasara. Ka buɗe Amana RentalHub don ganin rasit da cikakken bayani.'},
    ig: {title:'Ịkwụ ụgwọ ụlọ gara nke ọma',message:'A natara ụgwọ ụlọ gị nke ọma. Mepee Amana RentalHub ka ị hụ risit na nkọwa.'},
    yo: {title:'Sísan owó ilé ti yọrí sí rere',message:'A ti gba owó ilé rẹ dáadáa. Ṣí Amana RentalHub láti wo rísíìtì àti àlàyé.'},
  },
  property_approved: {
    en: {title:'Property Approved',message:'Your property has been approved and is now live on Amana RentalHub. Tenants can now find it. Open My Properties to view your listing.'},
    ha: {title:'An amince da kadarar ku',message:'An amince da kadarar ku kuma tana kan Amana RentalHub yanzu. Masu haya za su iya ganinta. Buɗe My Properties don ganin jerin ku.'},
    ig: {title:'Akwadoro ụlọ gị',message:'Akwadoro ụlọ gị ma ọ dị ugbu a na Amana RentalHub. Ndị na-achọ ụlọ nwere ike ịhụ ya. Mepee My Properties ka ị hụ ndepụta gị.'},
    yo: {title:'A fọwọ́sí ilé rẹ',message:'A ti fọwọ́sí ilé rẹ, ó sì wà lórí Amana RentalHub báyìí. Àwọn ayalégbé lè rí i. Ṣí My Properties láti wo àkọsílẹ̀ rẹ.'},
  },
  application_approved: {
    en: {title:'Application Approved',message:'Your rental application has been approved. The landlord can now contact you. Open My Applications to see the next step.'},
    ha: {title:'An amince da aikace-aikacen haya',message:'An amince da aikace-aikacen hayar ku. Mai gida zai iya tuntuɓar ku yanzu. Buɗe My Applications don ganin mataki na gaba.'},
    ig: {title:'Akwadoro ngwa ụlọ gị',message:'Akwadoro ngwa ịgbazite ụlọ gị. Onye nwe ụlọ nwere ike ịkpọtụrụ gị ugbu a. Mepee My Applications ka ị hụ nzọụkwụ ọzọ.'},
    yo: {title:'A fọwọ́sí ìbéèrè ilé rẹ',message:'A ti fọwọ́sí ìbéèrè ìyá ilé rẹ. Onílé lè kàn sí ọ báyìí. Ṣí My Applications láti wo ìgbésẹ̀ tó kàn.'},
  },
};
const getSpokenCopy = (eventType,language='en') => COPY[eventType]?.[language] || COPY[eventType]?.en || null;
module.exports={getSpokenCopy};
