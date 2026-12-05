import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {fireEvent,within} from '@testing-library/dom';
import {afterEach,beforeEach,expect,test,vi} from 'vitest';
import MyProperties from './MyProperties';

const mocks=vi.hoisted(()=>({load:vi.fn(),toggle:vi.fn(),unlist:vi.fn(),success:vi.fn(),error:vi.fn(),t:(key,fallback)=>typeof fallback==='string'?fallback:key==='damage.button_label'?'Property Maintenance Assessment':key}));
vi.mock('react-i18next',()=>({useTranslation:()=>({t:mocks.t})}));
vi.mock('react-router-dom',()=>({Link:({children})=><span>{children}</span>}));
vi.mock('../hooks/useAuth',()=>({useAuth:()=>({user:{id:7,user_type:'landlord'}})}));
vi.mock('../services/propertyService',()=>({propertyService:{getMyProperties:mocks.load,toggleAvailability:mocks.toggle,unlistProperty:mocks.unlist}}));
vi.mock('react-toastify',()=>({toast:{success:mocks.success,error:mocks.error}}));
vi.mock('../components/common/Loader',()=>({default:()=><p>Loading</p>}));
vi.mock('../components/common/BackToDashboard',()=>({default:()=>null}));
vi.mock('../components/common/AppealModal',()=>({default:()=>null}));
vi.mock('../components/properties/PropertyUpdateEditor',()=>({default:()=>null}));
vi.mock('../components/properties/ListingAssistancePanel',()=>({default:()=>null}));
vi.mock('../components/damage/DamageReportCapture',()=>({default:({propertyId})=><div>Maintenance camera {propertyId}</div>}));
let root,container;
beforeEach(()=>{vi.clearAllMocks();globalThis.IS_REACT_ACT_ENVIRONMENT=true;mocks.load.mockResolvedValue({success:true,data:[{id:12,title:'Test rental',is_verified:true,is_available:true,status:'available'}]});mocks.toggle.mockImplementation(async(_id,value)=>({success:true,data:{is_available:value}}));mocks.unlist.mockResolvedValue({success:true,data:{is_available:false}});vi.spyOn(window,'confirm').mockReturnValue(true);container=document.createElement('div');document.body.appendChild(container);root=createRoot(container);});
afterEach(async()=>{await act(async()=>root.unmount());container.remove();vi.restoreAllMocks();});
test('property management buttons use the server state, retain the unlisted record, and open maintenance',async()=>{
  await act(async()=>{root.render(<MyProperties/>);});const ui=within(container);
  await act(async()=>fireEvent.click(ui.getByRole('button',{name:'Pause'})));expect(mocks.toggle).toHaveBeenCalledWith(12,false);
  await act(async()=>fireEvent.click(ui.getByRole('button',{name:'Activate'})));expect(mocks.toggle).toHaveBeenCalledWith(12,true);
  await act(async()=>fireEvent.click(ui.getByRole('button',{name:'Unlist'})));expect(mocks.unlist).toHaveBeenCalledWith(12);expect(ui.getByText('Test rental')).toBeTruthy();expect(ui.getByRole('button',{name:'Activate'})).toBeTruthy();
  await act(async()=>fireEvent.click(ui.getByRole('button',{name:/Property Maintenance Assessment/})));expect(ui.getByText('Maintenance camera 12')).toBeTruthy();
});
