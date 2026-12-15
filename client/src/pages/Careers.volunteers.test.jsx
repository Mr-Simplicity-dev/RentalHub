import {toast} from 'react-toastify';
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {fireEvent,waitFor,within} from '@testing-library/dom';
import {MemoryRouter} from 'react-router-dom';
import {vi} from 'vitest';
import '../i18n';
import Careers from './Careers';
import api from '../services/api';
import VolunteerReceipt from '../components/careers/VolunteerReceipt';
import copy from '../i18n/volunteerTranslations';
vi.mock('../services/api',()=>({default:{get:vi.fn(),post:vi.fn(),put:vi.fn()}}));
vi.mock('react-toastify',()=>({toast:{success:vi.fn(),error:vi.fn(),warn:vi.fn()}}));
vi.mock('../components/common/TurnstileWidget',async()=>{const React=await import('react');return{default:React.forwardRef(({onToken},ref)=>{React.useEffect(()=>{onToken?.('test-token');},[onToken]);React.useImperativeHandle(ref,()=>({reset:()=>{}}));return null;})};});
vi.mock('framer-motion',async()=>{
 const React=await import('react');const elements={};
 return{useReducedMotion:()=>false,AnimatePresence:({children})=>children,motion:new Proxy({},{get:(_,tag)=>elements[tag]||(elements[tag]=React.forwardRef(({initial,animate,exit,transition,whileHover,whileTap,layout,...props},ref)=>React.createElement(tag,{...props,ref})))})};
});
let container,root;
const roles=[{id:1,title:'Paid Employment Role',opportunity_type:'employment',application_fee:5000,premium_fee:8000},{id:2,title:'Community Volunteer',opportunity_type:'volunteer',application_fee:0,premium_fee:0,description:'Community outreach and support.'}];
beforeEach(()=>{globalThis.IS_REACT_ACT_ENVIRONMENT=true;window.localStorage.clear();vi.clearAllMocks();container=document.createElement('div');document.body.appendChild(container);root=createRoot(container);});
afterEach(async()=>{await act(async()=>root.unmount());container.remove();});
function mockPublic(settings){api.get.mockImplementation(async url=>{
 if(url.includes('/locations/lgas/'))return{data:{data:url.endsWith('Lagos')?['Ikeja']:['Abaji','Bwari','Gwagwalada','Kuje','Kwali','Municipal Area Council']}};
 if(url==='/recruitment/status')return{data:{data:settings}};
 if(url==='/recruitment/locations/states')return{data:{data:[{name:'FCT',displayName:'Abuja',volunteer_lgas:['Abaji','Bwari','Gwagwalada','Kuje','Kwali','Municipal Area Council']},{name:'Lagos',displayName:'Lagos',volunteer_lgas:[]}]}};
 if(url==='/recruitment/roles/active')return{data:{data:roles.filter(role=>role.opportunity_type==='volunteer'?settings.volunteer_applications_enabled:settings.is_active)}};
 return{data:{data:[]}};
});}
async function mount(url='/careers'){await act(async()=>{root.render(<MemoryRouter initialEntries={[url]}><Careers/></MemoryRouter>);});}
test.each([[false,true],[true,false],[true,true]])('independent availability employment=%s volunteer=%s',async(employment,volunteer)=>{
 mockPublic({is_active:employment,volunteer_applications_enabled:volunteer});await mount();
 await waitFor(()=>expect(container.querySelector('article')).toBeTruthy());
 expect(container.querySelector('form')).toBeNull();
 expect(container.textContent.includes('Community Volunteer')).toBe(volunteer);expect(container.textContent.includes('Paid Employment Role')).toBe(employment);
});
test('both toggles OFF shows no application form',async()=>{mockPublic({is_active:false,volunteer_applications_enabled:false});await mount();expect(container.querySelector('form')).toBeNull();expect(api.get.mock.calls.some(([url])=>url==='/recruitment/roles/active')).toBe(false);});
test('volunteer deep link focuses the volunteer category and selection removes the premium track',async()=>{
 mockPublic({is_active:true,volunteer_applications_enabled:true});await mount('/careers?type=volunteer');
 const ui=within(container);expect(container.textContent).toContain('Community Volunteer');expect(container.textContent).not.toContain('Paid Employment Role');
 await act(async()=>fireEvent.click(ui.getAllByRole('button',{name:'Apply as Volunteer'})[0]));
 expect(container.querySelector('select[name="application_track"]')).toBeNull();expect(container.textContent).toContain(copy.en.volunteer_motivation);expect(container.textContent).toContain(copy.en.volunteer_availability);expect(container.textContent).toContain(copy.en.volunteer_free);
 expect(api.post).not.toHaveBeenCalled();
});
test('status API failure fails closed and offers retry without an application form',async()=>{api.get.mockRejectedValue(new Error('unavailable'));await mount();expect(container.querySelector('form')).toBeNull();expect(api.post).not.toHaveBeenCalled();expect(within(container).getByRole('button',{name:/try again/i})).toBeTruthy();});
test('volunteer receipt confirms manual review and offers optional CV without payment or guaranteed interview',async()=>{
 await act(async()=>root.render(<VolunteerReceipt application={{reference_number:'ARH-APP-ABC',opportunity_type:'volunteer',status:'submitted',role_title:'Community Volunteer'}} onFileChange={()=>{}} onUpload={()=>{}}/>));
 expect(container.textContent).toContain(copy.en.volunteer_received);expect(container.textContent).toContain(copy.en.volunteer_confirmation);expect(container.querySelector('input[type="file"]')).toBeTruthy();expect(container.querySelector('input[type="file"]').required).toBe(false);expect(container.textContent).not.toMatch(/Paystack|premium|guaranteed interview/i);
});
test('all supported locales contain complete volunteer copy without replacing existing translations',()=>{const keys=Object.keys(copy.en).sort();expect(Object.keys(copy).sort()).toEqual(['ar','en','fr','ha','ig','ru','yo','zh']);for(const values of Object.values(copy)){expect(Object.keys(values).sort()).toEqual(keys);expect(Object.values(values).every(Boolean)).toBe(true);}});

test('submitting a volunteer form shows the receipt and never initializes payment',async()=>{
 mockPublic({is_active:false,volunteer_applications_enabled:true});
 const application={id:27,opportunity_type:'volunteer',status:'submitted',payment_status:'not_applicable',application_fee:0,full_name:'Community Applicant',email_address:'community@example.test',reference_number:'ARH-APP-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',role_title:'Community Volunteer'};
 const get=api.get.getMockImplementation();
 api.get.mockImplementation(url=>url.startsWith('/recruitment/my-application')?Promise.resolve({data:{data:application}}):url.includes('/locations/lgas/')?Promise.resolve({data:{data:['Gwagwalada']}}):get(url));
 api.post.mockResolvedValue({data:{success:true,data:application}});
 await mount('/careers?type=volunteer');
 await act(async()=>fireEvent.click(within(container).getAllByRole('button',{name:'Apply as Volunteer'})[0]));
 const set=async(name,value)=>{await act(async()=>fireEvent.change(container.querySelector('[name="'+name+'"]'),{target:{value}}));};
 for(const[name,value]of Object.entries({full_name:'Community Applicant',phone_number:'08012345678',email_address:'community@example.test',area_locality:'Kutunku',residential_address:'Local address',suitability_reason:'Relevant experience',volunteer_motivation:'Community support',availability:'Saturdays'}))await set(name,value);
 await set('state_name','Abuja');await waitFor(()=>expect(container.querySelector('select[name="lga_name"]').options.length).toBe(2));await set('lga_name','Gwagwalada');
 await set('preferred_service_state','Abuja');await waitFor(()=>expect(container.querySelector('select[name="preferred_service_lga"]').options.length).toBe(2));await set('preferred_service_lga','Gwagwalada');
 const languageIds=['nige1257','haus1257'];
 for(const id of languageIds)await act(async()=>fireEvent.change(within(container).getByLabelText('Choose a language'),{target:{value:id}}));
 for(const select of within(container).getAllByLabelText('Speaking / understanding (or signing)'))await act(async()=>fireEvent.change(select,{target:{value:'conversational'}}));
 for(const select of within(container).getAllByLabelText('Reading / writing'))await act(async()=>fireEvent.change(select,{target:{value:'basic'}}));
 await act(async()=>fireEvent.submit(container.querySelector('form')));
 expect(toast.error.mock.calls).toEqual([]);
 await waitFor(()=>expect(container.textContent).toContain(copy.en.volunteer_received));
 expect(api.post.mock.calls.map(([url])=>url)).toEqual(['/recruitment/apply']);expect(container.textContent).not.toContain('Pay Application Access Fee');
});

test.each(['/careers','/careers?type=volunteer'])('volunteer-only intake never shows an employment fee before or after selection: %s',async(url)=>{
 mockPublic({is_active:false,volunteer_applications_enabled:true});await mount(url);
 const assertFree=()=>{expect(container.textContent).not.toContain('Application Access Fee');expect(container.textContent).not.toContain('5,000');expect(container.textContent).not.toContain('This fee unlocks');expect(container.querySelector('select[name="application_track"]')).toBeNull();expect(container.textContent).toContain(copy.en.volunteer_free);};
 assertFree();await act(async()=>fireEvent.click(within(container).getAllByRole('button',{name:'Apply as Volunteer'})[0]));assertFree();expect(api.post).not.toHaveBeenCalled();
});
test('employment fees remain available only for selected employment roles and disappear when switching to volunteers',async()=>{
 mockPublic({is_active:true,volunteer_applications_enabled:true});await mount();
 expect(container.textContent).not.toContain('Application Access Fee');
 await act(async()=>fireEvent.click(within(container).getByRole('button',{name:'Apply for Employment'})));
 expect(container.textContent).toContain('Application Access Fee');expect(container.querySelector('select[name="application_track"]')).toBeTruthy();
 await act(async()=>fireEvent.click(within(container).getByRole('button',{name:'Back'})));
 await act(async()=>fireEvent.click(within(container).getByRole('button',{name:copy.en.opportunity_volunteer})));
 expect(container.textContent).not.toContain('Application Access Fee');expect(container.textContent).not.toContain('5,000');expect(container.querySelector('select[name="application_track"]')).toBeNull();
 await act(async()=>fireEvent.click(within(container).getAllByRole('button',{name:'Apply as Volunteer'})[0]));
 expect(container.textContent).not.toContain('Application Access Fee');expect(container.textContent).toContain(copy.en.volunteer_free);
});

test('a saved employment draft cannot show a fee or submit an employment application from the volunteer category',async()=>{
 window.localStorage.setItem('rentalhub_careers_application_draft',JSON.stringify({role_id:'1',full_name:'Returning Applicant',email_address:'returning@example.test',phone_number:'08012345678',application_track:'premium'}));
 mockPublic({is_active:true,volunteer_applications_enabled:true});await mount('/careers?type=volunteer');
 expect(container.textContent).not.toContain('Application Access Fee');expect(container.textContent).not.toContain('5,000');expect(container.querySelector('select[name="application_track"]')).toBeNull();
 expect(container.querySelector('form')).toBeNull();expect(api.post).not.toHaveBeenCalled();
});

test('volunteer role cards show complete responsibilities and learning-friendly eligibility before applying',async()=>{
 const description='About this opportunity\nThis is an unpaid volunteer role supporting Amana RentalHub NG users.\n\nWhat you will do\n- Answer first-line support questions through approved channels.\n- Record clear notes and escalate payment, identity and ownership decisions.\n\nWhat we are looking for\n- Practical customer-service experience or a genuine willingness to learn.\n- No degree, HND, OND or formal certificate is required.\n\nRole boundaries\n- Volunteers are first-line helpers, not support administrators.';
 const longRole={...roles[1],description};
 mockPublic({is_active:false,volunteer_applications_enabled:true});
 const get=api.get.getMockImplementation();
 api.get.mockImplementation(url=>url==='/recruitment/roles/active'?Promise.resolve({data:{data:[longRole]}}):get(url));
 await mount('/careers?type=volunteer');
 await waitFor(()=>expect(container.textContent).toContain('No degree, HND, OND or formal certificate is required.'));
 expect(container.textContent).toContain(copy.en.volunteer_open_to_all);
 await act(async()=>fireEvent.click(within(container).getByRole('button',{name:copy.en.role_details_show})));
 expect(within(container).getByRole('button',{name:copy.en.role_details_hide})).toBeTruthy();
});

test('education is optional for volunteer roles and remains required for employment',async()=>{
 mockPublic({is_active:true,volunteer_applications_enabled:true});await mount();
 await act(async()=>fireEvent.click(within(container).getAllByRole('button',{name:'Apply as Volunteer'})[0]));
 expect(container.querySelector('[name="highest_education"]').required).toBe(false);
 expect(container.textContent).toContain(copy.en.volunteer_no_degree);
 await act(async()=>fireEvent.click(within(container).getByRole('button',{name:'Back'})));
 await act(async()=>fireEvent.click(within(container).getByRole('button',{name:'Apply for Employment'})));
 expect(container.querySelector('[name="highest_education"]').required).toBe(true);
});

test('deep link to a category with no available roles shows an empty state instead of an unusable form',async()=>{
 mockPublic({is_active:true,volunteer_applications_enabled:false});await mount('/careers?type=volunteer');
 await waitFor(()=>expect(container.textContent).toContain(copy.en.no_opportunities));
 expect(container.querySelector('form')).toBeNull();
 expect(container.textContent).not.toContain('Apply as Volunteer');
});


test('Apply opens a separate form; Back preserves entered details and the dropdown can change roles',async()=>{
 mockPublic({is_active:true,volunteer_applications_enabled:true});await mount();
 const ui=within(container);
 expect(container.querySelector('form')).toBeNull();
 expect(container.textContent).not.toContain('Career Application Form');
 expect(ui.getByRole('heading',{name:'Recruitment Portal'}).classList.contains('text-center')).toBe(true);
 await act(async()=>fireEvent.click(ui.getByRole('button',{name:'Apply as Volunteer'})));
 expect(container.querySelector('article')).toBeNull();
 expect(ui.getByRole('heading',{name:'Career Application Form'}).parentElement.classList.contains('text-center')).toBe(true);
 expect(container.querySelector('select[name="role_id"]').value).toBe('2');
 await act(async()=>fireEvent.change(container.querySelector('[name="full_name"]'),{target:{value:'Returning Applicant'}}));
 await act(async()=>fireEvent.change(container.querySelector('select[name="role_id"]'),{target:{value:'1'}}));
 expect(container.textContent).toContain('Application Access Fee');
 await act(async()=>fireEvent.click(ui.getByRole('button',{name:'Back'})));
 expect(container.querySelector('form')).toBeNull();
 await act(async()=>fireEvent.click(ui.getByRole('button',{name:'Apply as Volunteer'})));
 expect(container.querySelector('[name="full_name"]').value).toBe('Returning Applicant');
 expect(container.querySelector('select[name="role_id"]').value).toBe('2');
 expect(container.textContent).not.toContain('Application Access Fee');
 expect(api.post).not.toHaveBeenCalled();
});

test('FCT volunteer roles offer all six councils separately from residence and reset on role change',async()=>{
 mockPublic({is_active:false,volunteer_applications_enabled:true});const get=api.get.getMockImplementation();
 api.get.mockImplementation(url=>url==='/recruitment/roles/active'?Promise.resolve({data:{data:[roles[1],{id:3,title:'Volunteer LGA Admin — FCT',opportunity_type:'volunteer',service_state:'FCT',application_fee:0,premium_fee:0}]}}):get(url));
 await mount('/careers?type=volunteer');await act(async()=>fireEvent.click(within(container).getAllByRole('button',{name:'Apply as Volunteer'})[1]));
 const state=container.querySelector('[name="preferred_service_state"]'),lga=container.querySelector('[name="preferred_service_lga"]');
 expect(Array.from(state.options).map(o=>o.value)).toEqual(['','Abuja','Lagos']);expect(state.value).toBe('Abuja');
 await waitFor(()=>expect(lga.options.length).toBe(7));await act(async()=>fireEvent.change(lga,{target:{value:'Bwari'}}));
 await act(async()=>fireEvent.change(container.querySelector('[name="state_name"]'),{target:{value:'Lagos'}}));expect(state.value).toBe('Abuja');expect(lga.value).toBe('Bwari');
 await act(async()=>fireEvent.change(container.querySelector('[name="role_id"]'),{target:{value:'2'}}));
 expect(container.querySelector('[name="preferred_service_state"]').value).toBe('');expect(container.querySelector('[name="preferred_service_lga"]').value).toBe('');
 expect(Array.from(container.querySelector('[name="preferred_service_state"]').options).map(o=>o.value)).toContain('Lagos');
 await act(async()=>fireEvent.change(state,{target:{value:'Lagos'}}));
 await waitFor(()=>expect(Array.from(lga.options).find(o=>o.value==='Ikeja')?.disabled).toBe(true));
 expect(within(container).getByRole('status').textContent).toMatch(/not open/);
});

test('every recruitment and volunteer position card has a WhatsApp share link with role deep-link support', async () => {
  mockPublic({ is_active: true, volunteer_applications_enabled: true });
  await mount();

  const ui = within(container);
  const shareLinks = ui.getAllByRole('link', { name: /Share .* on WhatsApp/i });
  expect(shareLinks).toHaveLength(2);

  const employmentHref = shareLinks[0].getAttribute('href') || '';
  expect(employmentHref.startsWith('https://wa.me/?text=')).toBe(true);
  const employmentDecoded = decodeURIComponent(employmentHref.slice('https://wa.me/?text='.length));
  expect(employmentDecoded).toContain('*Job Opportunity at Amana RentalHub NG: Paid Employment Role*');
  expect(employmentDecoded).not.toContain('Free to apply');
  expect(employmentDecoded).toContain('/careers?type=employment&role=1');

  const volunteerHref = shareLinks[1].getAttribute('href') || '';
  expect(volunteerHref.startsWith('https://wa.me/?text=')).toBe(true);
  const volunteerDecoded = decodeURIComponent(volunteerHref.slice('https://wa.me/?text='.length));
  expect(volunteerDecoded).toContain('*Volunteer Opportunity at Amana RentalHub NG: Community Volunteer*');
  expect(volunteerDecoded).toContain('Free to apply');
  expect(volunteerDecoded).toContain('/careers?type=volunteer&role=2');

  await act(async () => root.unmount());
  root = createRoot(container);
  await mount('/careers?type=employment&role=1');
  await waitFor(() => {
    expect(container.querySelector('select[name="role_id"]')?.value).toBe('1');
  });

  await act(async () => root.unmount());
  root = createRoot(container);
  await mount('/careers?type=volunteer&role=2');
  await waitFor(() => {
    expect(container.querySelector('select[name="role_id"]')?.value).toBe('2');
  });
});

test('WhatsApp share link includes the full multi-line job description without truncation', async () => {
  const longDescription =
    'Coordinate verified community outreach across assigned wards, guide landlords and tenants through onboarding, and report weekly field activity.\n\nResponsibilities:\n- Assist local residents with property listings\n- Support neighborhood verification visits and feedback follow-ups';
  mockPublic({ is_active: true, volunteer_applications_enabled: true });
  const baseGet = api.get.getMockImplementation();
  api.get.mockImplementation((url) =>
    url === '/recruitment/roles/active'
      ? Promise.resolve({
          data: {
            data: [
              {
                id: 9,
                title: 'Field Outreach Volunteer',
                opportunity_type: 'volunteer',
                service_state: 'Lagos',
                description: longDescription,
                application_fee: 0,
                premium_fee: 0,
              },
            ],
          },
        })
      : baseGet(url)
  );
  await mount('/careers?type=volunteer');

  const shareLink = within(container).getByRole('link', {
    name: /Share Field Outreach Volunteer on WhatsApp/i,
  });
  const href = shareLink.getAttribute('href') || '';
  const decoded = decodeURIComponent(href.slice('https://wa.me/?text='.length));
  expect(decoded).toContain('*Job Description:*');
  expect(decoded).toContain(longDescription);
  expect(decoded).toContain('Location: Lagos');
  expect(decoded).toContain('/careers?type=volunteer&role=9');
});
