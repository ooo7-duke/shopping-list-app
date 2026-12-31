import { useState } from 'react';
import { useApp } from '../AppContext.jsx';
import { can } from '../lib/config.js';
import StoreManagement from './StoreManagement.jsx';
import { StoresSheet } from './TripsView.jsx';

function StorePage(){
  const [nearby,setNearby]=useState(false);
  return <>
    <div className="section-h"><h1>Stores</h1></div>
    <StoreManagement standalone onNearby={()=>setNearby(true)} />
    {nearby&&<StoresSheet onClose={()=>setNearby(false)}/>}
  </>;
}

export default function StoresView(){
  const {account,role}=useApp();
  if(!can(role,'edit'))return null;
  return <StorePage key={account.id}/>;
}
