import 'dotenv/config';
import { initPersistence, saveDatabase } from '../server/src/data/persistence.ts';
import { generateDefaultDpCodes, mockDb } from '../server/src/data/mockDb.ts';
import { Account, PortfolioConfig } from '../server/src/types.ts';

initPersistence();

if (mockDb.dpCodes.length === 0) {
  mockDb.dpCodes = generateDefaultDpCodes();
}

const now = new Date().toISOString();
const today = now.slice(0, 10);
const endDate = new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10);

const existingPortfolio = mockDb.portfolios.find((p) => p.code === 'HDFC-PL-500');
const portfolioId = existingPortfolio?.id || `pf-seed-${Date.now()}`;

if (!existingPortfolio) {
  const portfolio: PortfolioConfig = {
    id: portfolioId,
    agencyId: mockDb.agencies[0]?.id || 'ag-1',
    name: 'HDFC Personal Loan Q4',
    code: 'HDFC-PL-500',
    clientName: 'HDFC Bank',
    productType: 'Personal Loan',
    description: 'Sample seeded portfolio with 500 borrower accounts',
    bucket: 'B1 (31-60)',
    minOverdueAmount: 5000,
    maxOverdueAmount: 500000,
    minLoanAmount: 25000,
    maxLoanAmount: 2500000,
    allocationFrom: today,
    allocationTo: endDate,
    startDate: today,
    endDate,
    status: 'Active',
    createdBy: 'Seed Script',
    createdAt: today,
    updatedAt: today,
  };
  mockDb.portfolios.unshift(portfolio);
}

const existingCount = mockDb.accounts.filter((a) => a.portfolioId === portfolioId).length;
if (existingCount < 500) {
  const cities = ['Mumbai', 'Delhi', 'Bengaluru', 'Pune', 'Hyderabad', 'Chennai'];
  const states = ['MH', 'DL', 'KA', 'MH', 'TS', 'TN'];
  const buckets = ['B0 (0-30)', 'B1 (31-60)', 'B2 (61-90)', 'B3 (91-180)'];
  const disps = ['PTP', 'CBK', 'BPTP', 'LPTP', 'RNR', 'NC'] as const;
  const toCreate = 500 - existingCount;
  for (let i = 1; i <= toCreate; i += 1) {
    const num = existingCount + i;
    const dpd = (num * 7) % 180;
    const cIdx = num % cities.length;
    const acc: Account = {
      id: `acc-seed-${num}`,
      agencyId: mockDb.agencies[0]?.id || 'ag-1',
      accountNumber: `AC-SEED-${String(num).padStart(4, '0')}`,
      customerName: `Borrower ${String(num).padStart(3, '0')}`,
      crNumber: `CR-${900000 + num}`,
      phone: `98${String(10000000 + num).slice(-8)}`,
      altPhone: '',
      email: `borrower${num}@example.com`,
      address: `${num} MG Road, ${cities[cIdx]}`,
      city: cities[cIdx],
      state: states[cIdx],
      pincode: `4000${String(num % 90 + 10)}`,
      dueDate: today,
      source: 'Seed Script',
      campaign: 'HDFC Personal Loan Q4',
      group: 'Personal Loan',
      bucket: buckets[num % buckets.length],
      tcl: 'Standard',
      fosId: '',
      fosName: 'Unassigned',
      agentId: '',
      agentName: 'Unassigned',
      principalAmount: 50000 + (num % 20) * 15000,
      overdueAmount: 5000 + (num % 15) * 2500,
      ptpAmount: 0,
      dpd,
      disposition: disps[num % disps.length],
      dpCode: disps[num % disps.length],
      vintage: dpd > 90 ? '6-12M' : '0-3M',
      lastContactedAt: now,
      nextFollowUpAt: now,
      portfolioId,
      createdAt: now,
      status: 'Active',
    };
    mockDb.accounts.push(acc);
  }
}

saveDatabase();
console.log(`[Seed Portfolio] Ready: portfolio=${portfolioId}, accounts=${mockDb.accounts.filter((a) => a.portfolioId === portfolioId).length}`);
