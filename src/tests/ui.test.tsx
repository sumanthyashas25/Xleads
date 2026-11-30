import {fireEvent, render, screen} from '@testing-library/react';
import {describe, expect, it, vi} from 'vitest';
import {DashboardView} from '../components/DashboardView';
import {DiscoveryView} from '../components/DiscoveryView';
import {LeadsExplorerView} from '../components/LeadsExplorerView';
import {BUILTIN_CATEGORIES} from '../data/categories';
import {PRECONFIGURED_SOUTH_BENGALURU_LOCATIONS} from '../data/locations';
import {DEFAULT_APP_SETTINGS} from '../db/database';
import {BusinessRecord, PhoneNumberRecord} from '../types/leads';

vi.mock('../components/BusinessMap', () => ({
  BusinessMap: ({locationName, radiusKm}: {locationName: string; radiusKm: number}) => (
    <div data-testid="mock-business-map">
      {locationName} ({radiusKm} km)
    </div>
  ),
}));

describe('X.MAX LEADS UI Components & Honest Metrics', () => {
  it('renders clean zero metrics in DashboardView when no businesses are stored', () => {
    const onNavigate = vi.fn();
    render(
      <DashboardView
        businesses={[]}
        phones={[]}
        crmRecords={[]}
        searchJobs={[]}
        onNavigate={onNavigate}
      />
    );

    expect(screen.getByText('Agency Lead Operations')).toBeInTheDocument();
    expect(screen.getByText('Ready to discover genuine businesses in South Bengaluru')).toBeInTheDocument();
    const zeros = screen.getAllByText('0');
    expect(zeros.length).toBeGreaterThanOrEqual(10);

    fireEvent.click(screen.getByRole('button', {name: /Launch Jigani Search/i}));
    expect(onNavigate).toHaveBeenCalledWith('discover');
  });

  it('defaults DiscoveryView to Jigani, 5 km radius, and default 4 categories (cafe, clothing, products, restaurant)', () => {
    render(
      <DiscoveryView
        locations={PRECONFIGURED_SOUTH_BENGALURU_LOCATIONS}
        categories={BUILTIN_CATEGORIES}
        businesses={[]}
        searchJobs={[]}
        onDataChanged={async () => {}}
        onSelectBusiness={() => {}}
      />
    );

    const locationSelect = screen.getByLabelText(/Selected Location/i) as HTMLSelectElement;
    expect(locationSelect.value).toBe('loc-jigani');
    expect(screen.getByText(/2\. Multiple Categories \(4 selected\)/i)).toBeInTheDocument();
    expect(screen.getByTestId('mock-business-map')).toHaveTextContent('Jigani (5 km)');

    fireEvent.click(screen.getByRole('button', {name: '2 km'}));
    expect(screen.getByTestId('mock-business-map')).toHaveTextContent('Jigani (2 km)');

    fireEvent.click(screen.getByRole('button', {name: 'Clear All'}));
    expect(screen.getByText(/2\. Multiple Categories \(0 selected\)/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', {name: 'Select All'}));
    expect(
      screen.getByText(new RegExp(`2\\. Multiple Categories \\(${BUILTIN_CATEGORIES.length} selected\\)`, 'i'))
    ).toBeInTheDocument();
  });

  it('filters and toggles views in LeadsExplorerView', () => {
    const biz: BusinessRecord = {
      id: 'b1',
      name: 'Jigani Care Clinic',
      normalizedName: 'jigani care clinic',
      categoryIds: ['cat-dental-clinics'],
      categoryNames: ['Dental clinics'],
      primaryArea: 'Jigani',
      searchLocationId: 'loc-jigani',
      address: 'APC Circle, Jigani',
      lat: 12.7825,
      lng: 77.6432,
      coordinateVerified: true,
      distanceKm: 0.25,
      socialLinks: [],
      directoryLinks: [],
      websiteStatus: 'No Official Website Found',
      officialWebsiteUrl: null,
      websiteDomain: null,
      websiteVerifiedAt: '2026-01-01T00:00:00.000Z',
      qualificationStatus: 'Qualified',
      leadScore: 85,
      leadPriority: 'High',
      scoreBreakdown: [],
      recommendedServices: ['Website design', 'SEO'],
      sourceSummary: 'OpenStreetMap / Overpass',
      primarySourceUrl: 'https://www.openstreetmap.org/node/1',
      lastCheckedAt: '2026-01-01T00:00:00.000Z',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      potentialDuplicateIds: [],
      duplicateReviewFlag: false,
      doNotContact: false,
    };

    const phone: PhoneNumberRecord = {
      id: 'p1',
      businessId: 'b1',
      originalPhone: '9845011223',
      normalizedPhone: '+91 98450 11223',
      whatsappDigits: '919845011223',
      type: 'mobile',
      source: 'OpenStreetMap',
      sourceUrl: 'https://www.openstreetmap.org/node/1',
      retrievedAt: '2026-01-01T00:00:00.000Z',
      verificationStatus: 'Published',
    };

    render(
      <LeadsExplorerView
        businesses={[biz]}
        phones={[phone]}
        crmRecords={[]}
        categories={BUILTIN_CATEGORIES}
        settings={DEFAULT_APP_SETTINGS}
        onSelectBusiness={() => {}}
        onDataChanged={async () => {}}
      />
    );

    expect(screen.getByText('Lead Database (1 / 1)')).toBeInTheDocument();
    expect(screen.getByText('Jigani Care Clinic')).toBeInTheDocument();
    expect(screen.getByText('+91 98450 11223')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', {name: /Cards/i}));
    expect(screen.getByText('85/100')).toBeInTheDocument();

    const searchInput = screen.getByPlaceholderText(/Search name, address, area/i);
    fireEvent.change(searchInput, {target: {value: 'Nonexistent'}});
    expect(screen.getByText('No matching business records found.')).toBeInTheDocument();
  });
});
