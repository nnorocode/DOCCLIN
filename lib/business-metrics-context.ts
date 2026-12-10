'use client';
import {createContext,useContext} from 'react';
import type {FinanceTransaction} from '../app/inicio/finance-model';
export type BusinessMetrics={transactions:FinanceTransaction[];values:(label:string)=>number[];ranking:Array<{name:string;value:number}>;sources:Array<{name:string;value:number;color:string}>};
export const BusinessMetricsContext=createContext<BusinessMetrics>({transactions:[],values:()=>Array(12).fill(0),ranking:[],sources:[]});
export const useBusinessMetrics=()=>useContext(BusinessMetricsContext);
