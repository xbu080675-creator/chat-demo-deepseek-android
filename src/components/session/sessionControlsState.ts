import {create} from 'zustand'
import {closeMobileSider} from '../sider/mobileSiderState.js'
export const useSessionControls=create(()=>({open:false}))
export const openSessionControls=()=>{closeMobileSider();useSessionControls.setState({open:true})}
export const closeSessionControls=()=>useSessionControls.setState({open:false})
export const openCurrentWorkspace=()=>{closeSessionControls();window.dispatchEvent(new Event('chat-demo:open-workspace'))}
