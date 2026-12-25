export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      app_crashes: {
        Row: {
          app_version: string;
          fingerprint: string;
          first_seen: string;
          kind: string;
          last_seen: string;
          platform: string;
          screen: string;
          stack: string;
          times: number;
        };
        ComputedFields: never;
        Insert: {
          app_version: string;
          fingerprint: string;
          first_seen?: string;
          kind: string;
          last_seen?: string;
          platform: string;
          screen: string;
          stack: string;
          times?: number;
        };
        Update: {
          app_version?: string;
          fingerprint?: string;
          first_seen?: string;
          kind?: string;
          last_seen?: string;
          platform?: string;
          screen?: string;
          stack?: string;
          times?: number;
        };
        Relationships: [];
      };
      app_settings: {
        Row: {
          allow_sample_listings: boolean;
          bookings_enabled: boolean;
          full_refund_days: number;
          hold_minutes: number;
          id: boolean;
          partial_refund_bps: number;
          partial_refund_days: number;
          service_fee_bps: number;
        };
        ComputedFields: never;
        Insert: {
          allow_sample_listings?: boolean;
          bookings_enabled?: boolean;
          full_refund_days?: number;
          hold_minutes?: number;
          id?: boolean;
          partial_refund_bps?: number;
          partial_refund_days?: number;
          service_fee_bps?: number;
        };
        Update: {
          allow_sample_listings?: boolean;
          bookings_enabled?: boolean;
          full_refund_days?: number;
          hold_minutes?: number;
          id?: boolean;
          partial_refund_bps?: number;
          partial_refund_days?: number;
          service_fee_bps?: number;
        };
        Relationships: [];
      };
      bookings: {
        Row: {
          cancelled_at: string | null;
          cancelled_by: string | null;
          check_in: string;
          check_out: string;
          cleaning_fee_kobo: number;
          code: string;
          confirmed_at: string | null;
          created_at: string;
          guest_id: string;
          guests: number;
          hold_expires_at: string;
          host_id: string;
          id: string;
          listing_id: string;
          nightly_price_kobo: number;
          service_fee_kobo: number;
          status: Database['public']['Enums']['booking_status'];
          stay: unknown;
          subtotal_kobo: number;
          tax_kobo: number;
          total_kobo: number;
        };
        ComputedFields: never;
        Insert: {
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          check_in: string;
          check_out: string;
          cleaning_fee_kobo: number;
          code?: string;
          confirmed_at?: string | null;
          created_at?: string;
          guest_id: string;
          guests: number;
          hold_expires_at: string;
          host_id: string;
          id?: string;
          listing_id: string;
          nightly_price_kobo: number;
          service_fee_kobo: number;
          status?: Database['public']['Enums']['booking_status'];
          stay?: never;
          subtotal_kobo: number;
          tax_kobo?: number;
          total_kobo: number;
        };
        Update: {
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          check_in?: string;
          check_out?: string;
          cleaning_fee_kobo?: number;
          code?: string;
          confirmed_at?: string | null;
          created_at?: string;
          guest_id?: string;
          guests?: number;
          hold_expires_at?: string;
          host_id?: string;
          id?: string;
          listing_id?: string;
          nightly_price_kobo?: number;
          service_fee_kobo?: number;
          status?: Database['public']['Enums']['booking_status'];
          stay?: never;
          subtotal_kobo?: number;
          tax_kobo?: number;
          total_kobo?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'bookings_cancelled_by_fkey';
            columns: ['cancelled_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'bookings_cancelled_by_fkey';
            columns: ['cancelled_by'];
            isOneToOne: false;
            referencedRelation: 'public_profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'bookings_guest_id_fkey';
            columns: ['guest_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'bookings_guest_id_fkey';
            columns: ['guest_id'];
            isOneToOne: false;
            referencedRelation: 'public_profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'bookings_host_id_fkey';
            columns: ['host_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'bookings_host_id_fkey';
            columns: ['host_id'];
            isOneToOne: false;
            referencedRelation: 'public_profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'bookings_listing_id_fkey';
            columns: ['listing_id'];
            isOneToOne: false;
            referencedRelation: 'listings';
            referencedColumns: ['id'];
          },
        ];
      };
      calendar_events: {
        Row: {
          aliases: string[];
          ends_on: string;
          is_tentative: boolean;
          name: string;
          slug: string;
          starts_on: string;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          aliases?: string[];
          ends_on: string;
          is_tentative?: boolean;
          name: string;
          slug: string;
          starts_on: string;
          year: number;
        };
        Update: {
          aliases?: string[];
          ends_on?: string;
          is_tentative?: boolean;
          name?: string;
          slug?: string;
          starts_on?: string;
          year?: number;
        };
        Relationships: [];
      };
      conversations: {
        Row: {
          guest_id: string;
          guest_read_at: string;
          host_id: string;
          host_read_at: string;
          id: string;
          last_message_at: string;
          listing_id: string;
        };
        ComputedFields: never;
        Insert: {
          guest_id: string;
          guest_read_at?: string;
          host_id: string;
          host_read_at?: string;
          id?: string;
          last_message_at?: string;
          listing_id: string;
        };
        Update: {
          guest_id?: string;
          guest_read_at?: string;
          host_id?: string;
          host_read_at?: string;
          id?: string;
          last_message_at?: string;
          listing_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'conversations_guest_id_fkey';
            columns: ['guest_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'conversations_guest_id_fkey';
            columns: ['guest_id'];
            isOneToOne: false;
            referencedRelation: 'public_profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'conversations_host_id_fkey';
            columns: ['host_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'conversations_host_id_fkey';
            columns: ['host_id'];
            isOneToOne: false;
            referencedRelation: 'public_profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'conversations_listing_id_fkey';
            columns: ['listing_id'];
            isOneToOne: false;
            referencedRelation: 'listings';
            referencedColumns: ['id'];
          },
        ];
      };
      demo_payments: {
        Row: {
          amount_kobo: number;
          callback_url: string;
          created_at: string;
          id: number;
          reference: string;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          amount_kobo: number;
          callback_url: string;
          created_at?: string;
          id?: never;
          reference: string;
          status?: string;
        };
        Update: {
          amount_kobo?: number;
          callback_url?: string;
          created_at?: string;
          id?: never;
          reference?: string;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'demo_payments_reference_fkey';
            columns: ['reference'];
            isOneToOne: true;
            referencedRelation: 'payments';
            referencedColumns: ['reference'];
          },
        ];
      };
      demo_refunds: {
        Row: {
          amount_kobo: number;
          created_at: string;
          id: number;
          note: string;
          reference: string;
        };
        ComputedFields: never;
        Insert: {
          amount_kobo: number;
          created_at?: string;
          id?: never;
          note: string;
          reference: string;
        };
        Update: {
          amount_kobo?: number;
          created_at?: string;
          id?: never;
          note?: string;
          reference?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'demo_refunds_reference_fkey';
            columns: ['reference'];
            isOneToOne: false;
            referencedRelation: 'demo_payments';
            referencedColumns: ['reference'];
          },
        ];
      };
      listing_blocks: {
        Row: {
          blocked: unknown;
          id: string;
          listing_id: string;
          note: string | null;
        };
        ComputedFields: never;
        Insert: {
          blocked: unknown;
          id?: string;
          listing_id: string;
          note?: string | null;
        };
        Update: {
          blocked?: unknown;
          id?: string;
          listing_id?: string;
          note?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'listing_blocks_listing_id_fkey';
            columns: ['listing_id'];
            isOneToOne: false;
            referencedRelation: 'listings';
            referencedColumns: ['id'];
          },
        ];
      };
      listing_photos: {
        Row: {
          alt: string;
          id: string;
          listing_id: string;
          path: string;
          position: number;
        };
        ComputedFields: never;
        Insert: {
          alt: string;
          id?: string;
          listing_id: string;
          path: string;
          position?: number;
        };
        Update: {
          alt?: string;
          id?: string;
          listing_id?: string;
          path?: string;
          position?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'listing_photos_listing_id_fkey';
            columns: ['listing_id'];
            isOneToOne: false;
            referencedRelation: 'listings';
            referencedColumns: ['id'];
          },
        ];
      };
      listing_private: {
        Row: {
          access_instructions: string;
          address: string;
          contact_phone: string;
          exact_lat: number | null;
          exact_lng: number | null;
          listing_id: string;
        };
        ComputedFields: never;
        Insert: {
          access_instructions?: string;
          address: string;
          contact_phone: string;
          exact_lat?: number | null;
          exact_lng?: number | null;
          listing_id: string;
        };
        Update: {
          access_instructions?: string;
          address?: string;
          contact_phone?: string;
          exact_lat?: number | null;
          exact_lng?: number | null;
          listing_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'listing_private_listing_id_fkey';
            columns: ['listing_id'];
            isOneToOne: true;
            referencedRelation: 'listings';
            referencedColumns: ['id'];
          },
        ];
      };
      listing_vetting: {
        Row: {
          checked_by: string;
          consent_date: string;
          listing_id: string;
          proof_of_permission: string;
        };
        ComputedFields: never;
        Insert: {
          checked_by: string;
          consent_date: string;
          listing_id: string;
          proof_of_permission: string;
        };
        Update: {
          checked_by?: string;
          consent_date?: string;
          listing_id?: string;
          proof_of_permission?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'listing_vetting_listing_id_fkey';
            columns: ['listing_id'];
            isOneToOne: true;
            referencedRelation: 'listings';
            referencedColumns: ['id'];
          },
        ];
      };
      listings: {
        Row: {
          area_slug: string;
          bathrooms: number;
          bedrooms: number;
          beds: number;
          check_in_time: string;
          check_out_time: string;
          cleaning_fee_kobo: number;
          created_at: string;
          description: string;
          events_allowed: boolean;
          external_ref: string | null;
          host_id: string;
          id: string;
          is_sample: boolean;
          max_guests: number;
          max_nights: number;
          min_nights: number;
          nightly_price_kobo: number;
          pets_allowed: boolean;
          property_type: Database['public']['Enums']['property_type'];
          public_lat: number;
          public_lng: number;
          search_text: unknown;
          smoking_allowed: boolean;
          status: Database['public']['Enums']['listing_status'];
          tags: string[];
          title: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          area_slug: string;
          bathrooms: number;
          bedrooms: number;
          beds: number;
          check_in_time?: string;
          check_out_time?: string;
          cleaning_fee_kobo?: number;
          created_at?: string;
          description: string;
          events_allowed?: boolean;
          external_ref?: string | null;
          host_id: string;
          id?: string;
          is_sample?: boolean;
          max_guests: number;
          max_nights?: number;
          min_nights?: number;
          nightly_price_kobo: number;
          pets_allowed?: boolean;
          property_type: Database['public']['Enums']['property_type'];
          public_lat: number;
          public_lng: number;
          search_text?: never;
          smoking_allowed?: boolean;
          status?: Database['public']['Enums']['listing_status'];
          tags?: string[];
          title: string;
          updated_at?: string;
        };
        Update: {
          area_slug?: string;
          bathrooms?: number;
          bedrooms?: number;
          beds?: number;
          check_in_time?: string;
          check_out_time?: string;
          cleaning_fee_kobo?: number;
          created_at?: string;
          description?: string;
          events_allowed?: boolean;
          external_ref?: string | null;
          host_id?: string;
          id?: string;
          is_sample?: boolean;
          max_guests?: number;
          max_nights?: number;
          min_nights?: number;
          nightly_price_kobo?: number;
          pets_allowed?: boolean;
          property_type?: Database['public']['Enums']['property_type'];
          public_lat?: number;
          public_lng?: number;
          search_text?: never;
          smoking_allowed?: boolean;
          status?: Database['public']['Enums']['listing_status'];
          tags?: string[];
          title?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'listings_area_slug_fkey';
            columns: ['area_slug'];
            isOneToOne: false;
            referencedRelation: 'places';
            referencedColumns: ['slug'];
          },
          {
            foreignKeyName: 'listings_host_id_fkey';
            columns: ['host_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'listings_host_id_fkey';
            columns: ['host_id'];
            isOneToOne: false;
            referencedRelation: 'public_profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      messages: {
        Row: {
          body: string;
          conversation_id: string;
          created_at: string;
          id: string;
          sender_id: string;
        };
        ComputedFields: never;
        Insert: {
          body: string;
          conversation_id: string;
          created_at?: string;
          id?: string;
          sender_id: string;
        };
        Update: {
          body?: string;
          conversation_id?: string;
          created_at?: string;
          id?: string;
          sender_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'messages_conversation_id_fkey';
            columns: ['conversation_id'];
            isOneToOne: false;
            referencedRelation: 'conversations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'messages_sender_id_fkey';
            columns: ['sender_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'messages_sender_id_fkey';
            columns: ['sender_id'];
            isOneToOne: false;
            referencedRelation: 'public_profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      notifications: {
        Row: {
          alert: string | null;
          attempts: number;
          booking_id: string | null;
          channel: Database['public']['Enums']['notification_channel'];
          claimed_at: string | null;
          conversation_id: string | null;
          created_at: string;
          id: string;
          kind: Database['public']['Enums']['notification_kind'];
          refund_id: string | null;
          status: Database['public']['Enums']['notification_status'];
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          alert?: string | null;
          attempts?: number;
          booking_id?: string | null;
          channel: Database['public']['Enums']['notification_channel'];
          claimed_at?: string | null;
          conversation_id?: string | null;
          created_at?: string;
          id?: string;
          kind: Database['public']['Enums']['notification_kind'];
          refund_id?: string | null;
          status?: Database['public']['Enums']['notification_status'];
          user_id: string;
        };
        Update: {
          alert?: string | null;
          attempts?: number;
          booking_id?: string | null;
          channel?: Database['public']['Enums']['notification_channel'];
          claimed_at?: string | null;
          conversation_id?: string | null;
          created_at?: string;
          id?: string;
          kind?: Database['public']['Enums']['notification_kind'];
          refund_id?: string | null;
          status?: Database['public']['Enums']['notification_status'];
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'notifications_booking_id_fkey';
            columns: ['booking_id'];
            isOneToOne: false;
            referencedRelation: 'bookings';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'notifications_conversation_id_fkey';
            columns: ['conversation_id'];
            isOneToOne: false;
            referencedRelation: 'conversations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'notifications_refund_id_fkey';
            columns: ['refund_id'];
            isOneToOne: false;
            referencedRelation: 'refunds';
            referencedColumns: ['id'];
          },
        ];
      };
      operator_alerts: {
        Row: {
          name: string;
          times: number;
          told_at: string;
        };
        ComputedFields: never;
        Insert: {
          name: string;
          times: number;
          told_at: string;
        };
        Update: {
          name?: string;
          times?: number;
          told_at?: string;
        };
        Relationships: [];
      };
      payment_events: {
        Row: {
          body_sha256: string;
          created_at: string;
          event: string;
          handled_note: string | null;
          payload: NonNullable<Json>;
          processed_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          body_sha256: string;
          created_at?: string;
          event: string;
          handled_note?: string | null;
          payload: NonNullable<Json>;
          processed_at?: string | null;
        };
        Update: {
          body_sha256?: string;
          created_at?: string;
          event?: string;
          handled_note?: string | null;
          payload?: NonNullable<Json>;
          processed_at?: string | null;
        };
        Relationships: [];
      };
      payments: {
        Row: {
          amount_kobo: number;
          answered_at: string | null;
          booking_id: string;
          channel: string | null;
          checked_at: string | null;
          created_at: string;
          id: string;
          paid_at: string | null;
          provider_transaction_id: string | null;
          reference: string;
          settled_by_hand_at: string | null;
          status: Database['public']['Enums']['payment_status'];
        };
        ComputedFields: never;
        Insert: {
          amount_kobo: number;
          answered_at?: string | null;
          booking_id: string;
          channel?: string | null;
          checked_at?: string | null;
          created_at?: string;
          id?: string;
          paid_at?: string | null;
          provider_transaction_id?: string | null;
          reference: string;
          settled_by_hand_at?: string | null;
          status?: Database['public']['Enums']['payment_status'];
        };
        Update: {
          amount_kobo?: number;
          answered_at?: string | null;
          booking_id?: string;
          channel?: string | null;
          checked_at?: string | null;
          created_at?: string;
          id?: string;
          paid_at?: string | null;
          provider_transaction_id?: string | null;
          reference?: string;
          settled_by_hand_at?: string | null;
          status?: Database['public']['Enums']['payment_status'];
        };
        Relationships: [
          {
            foreignKeyName: 'payments_booking_id_fkey';
            columns: ['booking_id'];
            isOneToOne: false;
            referencedRelation: 'bookings';
            referencedColumns: ['id'];
          },
        ];
      };
      payouts: {
        Row: {
          amount_kobo: number;
          booking_id: string;
          decided_at: string | null;
          host_id: string;
          note: string | null;
          paid_at: string | null;
          started_at: string | null;
          status: Database['public']['Enums']['payout_status'];
        };
        ComputedFields: never;
        Insert: {
          amount_kobo: number;
          booking_id: string;
          decided_at?: string | null;
          host_id: string;
          note?: string | null;
          paid_at?: string | null;
          started_at?: string | null;
          status?: Database['public']['Enums']['payout_status'];
        };
        Update: {
          amount_kobo?: number;
          booking_id?: string;
          decided_at?: string | null;
          host_id?: string;
          note?: string | null;
          paid_at?: string | null;
          started_at?: string | null;
          status?: Database['public']['Enums']['payout_status'];
        };
        Relationships: [
          {
            foreignKeyName: 'payouts_booking_id_fkey';
            columns: ['booking_id'];
            isOneToOne: true;
            referencedRelation: 'bookings';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payouts_host_id_fkey';
            columns: ['host_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payouts_host_id_fkey';
            columns: ['host_id'];
            isOneToOne: false;
            referencedRelation: 'public_profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      places: {
        Row: {
          aliases: string[];
          kind: Database['public']['Enums']['place_kind'];
          lat: number;
          lng: number;
          name: string;
          parent_slug: string | null;
          radius_km: number;
          slug: string;
        };
        ComputedFields: never;
        Insert: {
          aliases?: string[];
          kind: Database['public']['Enums']['place_kind'];
          lat: number;
          lng: number;
          name: string;
          parent_slug?: string | null;
          radius_km?: number;
          slug: string;
        };
        Update: {
          aliases?: string[];
          kind?: Database['public']['Enums']['place_kind'];
          lat?: number;
          lng?: number;
          name?: string;
          parent_slug?: string | null;
          radius_km?: number;
          slug?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'places_parent_slug_fkey';
            columns: ['parent_slug'];
            isOneToOne: false;
            referencedRelation: 'places';
            referencedColumns: ['slug'];
          },
        ];
      };
      profiles: {
        Row: {
          avatar_path: string | null;
          created_at: string;
          deleted_at: string | null;
          first_name: string;
          id: string;
          last_name: string;
          phone: string | null;
        };
        ComputedFields: never;
        Insert: {
          avatar_path?: string | null;
          created_at?: string;
          deleted_at?: string | null;
          first_name?: string;
          id: string;
          last_name?: string;
          phone?: string | null;
        };
        Update: {
          avatar_path?: string | null;
          created_at?: string;
          deleted_at?: string | null;
          first_name?: string;
          id?: string;
          last_name?: string;
          phone?: string | null;
        };
        Relationships: [];
      };
      push_tickets: {
        Row: {
          created_at: string;
          id: string;
          token: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id: string;
          token: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          token?: string;
        };
        Relationships: [];
      };
      push_tokens: {
        Row: {
          token: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          token: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          token?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'push_tokens_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'push_tokens_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'public_profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      rate_limits: {
        Row: {
          bucket: string;
          hits: number;
          window_start: string;
        };
        ComputedFields: never;
        Insert: {
          bucket: string;
          hits?: number;
          window_start: string;
        };
        Update: {
          bucket?: string;
          hits?: number;
          window_start?: string;
        };
        Relationships: [];
      };
      refunds: {
        Row: {
          amount_kobo: number;
          attempts: number;
          claimed_at: string | null;
          created_at: string;
          id: string;
          payment_id: string;
          provider_id: string | null;
          reason: string;
          status: Database['public']['Enums']['refund_status'];
        };
        ComputedFields: never;
        Insert: {
          amount_kobo: number;
          attempts?: number;
          claimed_at?: string | null;
          created_at?: string;
          id?: string;
          payment_id: string;
          provider_id?: string | null;
          reason: string;
          status?: Database['public']['Enums']['refund_status'];
        };
        Update: {
          amount_kobo?: number;
          attempts?: number;
          claimed_at?: string | null;
          created_at?: string;
          id?: string;
          payment_id?: string;
          provider_id?: string | null;
          reason?: string;
          status?: Database['public']['Enums']['refund_status'];
        };
        Relationships: [
          {
            foreignKeyName: 'refunds_payment_id_fkey';
            columns: ['payment_id'];
            isOneToOne: false;
            referencedRelation: 'payments';
            referencedColumns: ['id'];
          },
        ];
      };
      reports: {
        Row: {
          conversation_id: string | null;
          created_at: string;
          id: string;
          listing_id: string | null;
          reason: string;
          reporter_id: string;
          resolved_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          conversation_id?: string | null;
          created_at?: string;
          id?: string;
          listing_id?: string | null;
          reason: string;
          reporter_id: string;
          resolved_at?: string | null;
        };
        Update: {
          conversation_id?: string | null;
          created_at?: string;
          id?: string;
          listing_id?: string | null;
          reason?: string;
          reporter_id?: string;
          resolved_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'reports_conversation_id_fkey';
            columns: ['conversation_id'];
            isOneToOne: false;
            referencedRelation: 'conversations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'reports_listing_id_fkey';
            columns: ['listing_id'];
            isOneToOne: false;
            referencedRelation: 'listings';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'reports_reporter_id_fkey';
            columns: ['reporter_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'reports_reporter_id_fkey';
            columns: ['reporter_id'];
            isOneToOne: false;
            referencedRelation: 'public_profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      saved_listings: {
        Row: {
          created_at: string;
          listing_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          listing_id: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          listing_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'saved_listings_listing_id_fkey';
            columns: ['listing_id'];
            isOneToOne: false;
            referencedRelation: 'listings';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'saved_listings_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'saved_listings_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'public_profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      search_logs: {
        Row: {
          created_at: string;
          id: string;
          latency_ms: number | null;
          parsed: Json | null;
          query: string;
          result_count: number | null;
          used_fallback: boolean;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          latency_ms?: number | null;
          parsed?: Json | null;
          query: string;
          result_count?: number | null;
          used_fallback?: boolean;
        };
        Update: {
          created_at?: string;
          id?: string;
          latency_ms?: number | null;
          parsed?: Json | null;
          query?: string;
          result_count?: number | null;
          used_fallback?: boolean;
        };
        Relationships: [];
      };
      tags: {
        Row: {
          kind: Database['public']['Enums']['tag_kind'];
          label: string;
          slug: string;
          synonyms: string[];
        };
        ComputedFields: never;
        Insert: {
          kind: Database['public']['Enums']['tag_kind'];
          label: string;
          slug: string;
          synonyms?: string[];
        };
        Update: {
          kind?: Database['public']['Enums']['tag_kind'];
          label?: string;
          slug?: string;
          synonyms?: string[];
        };
        Relationships: [];
      };
      tax_rules: {
        Row: {
          id: string;
          is_active: boolean;
          name: string;
          place_slug: string;
          rate_bps: number;
        };
        ComputedFields: never;
        Insert: {
          id?: string;
          is_active?: boolean;
          name: string;
          place_slug: string;
          rate_bps: number;
        };
        Update: {
          id?: string;
          is_active?: boolean;
          name?: string;
          place_slug?: string;
          rate_bps?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'tax_rules_place_slug_fkey';
            columns: ['place_slug'];
            isOneToOne: false;
            referencedRelation: 'places';
            referencedColumns: ['slug'];
          },
        ];
      };
      user_blocks: {
        Row: {
          blocked_id: string;
          blocker_id: string;
        };
        ComputedFields: never;
        Insert: {
          blocked_id: string;
          blocker_id: string;
        };
        Update: {
          blocked_id?: string;
          blocker_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'user_blocks_blocked_id_fkey';
            columns: ['blocked_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'user_blocks_blocked_id_fkey';
            columns: ['blocked_id'];
            isOneToOne: false;
            referencedRelation: 'public_profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'user_blocks_blocker_id_fkey';
            columns: ['blocker_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'user_blocks_blocker_id_fkey';
            columns: ['blocker_id'];
            isOneToOne: false;
            referencedRelation: 'public_profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      user_roles: {
        Row: {
          role: Database['public']['Enums']['user_role'];
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          role: Database['public']['Enums']['user_role'];
          user_id: string;
        };
        Update: {
          role?: Database['public']['Enums']['user_role'];
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'user_roles_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'user_roles_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'public_profiles';
            referencedColumns: ['id'];
          },
        ];
      };
    };
    Views: {
      public_profiles: {
        Row: {
          avatar_path: string | null;
          first_name: string;
          id: string;
        };
        ComputedFields: never;
        Insert: {
          avatar_path?: string | null;
          first_name?: string | null;
          id?: string | null;
        };
        Update: {
          avatar_path?: string | null;
          first_name?: string | null;
          id?: string | null;
        };
        Relationships: [];
      };
    };
    Functions: {
      answer_demo_payment: { Args: { p_paid: boolean; p_reference: string }; Returns: string };
      block_dates: {
        Args: { p_from: string; p_listing: string; p_note?: string; p_to: string };
        Returns: string;
      };
      blurred_point: {
        Args: { p_host: string; p_lat: number; p_lng: number };
        Returns: Record<string, unknown>;
      };
      call_jobs_function: { Args: { p_job: string }; Returns: undefined };
      can_message: { Args: { p_conversation: string }; Returns: boolean };
      cancel_booking: {
        Args: { p_actor: string; p_booking: string; p_expected_refund_kobo?: number };
        Returns: number;
      };
      cancel_preview: { Args: { p_actor: string; p_booking: string }; Returns: number };
      cancel_refund: {
        Args: {
          b: Omit<
            Database['public']['Tables']['bookings']['Row'],
            Database['public']['Tables']['bookings']['ComputedFields']
          >;
          p_actor: string;
        };
        Returns: number;
      };
      chat_started: { Args: { p_conversation: string }; Returns: boolean };
      claim_notifications: {
        Args: { p_limit: number };
        Returns: {
          alert: string;
          booking_id: string;
          channel: Database['public']['Enums']['notification_channel'];
          check_in: string;
          check_out: string;
          code: string;
          conversation_id: string;
          email: string;
          extra_payment: boolean;
          id: string;
          kind: Database['public']['Enums']['notification_kind'];
          other_name: string;
          refund_kobo: number;
          stay: string;
          to_host: boolean;
          tokens: string[];
          total_kobo: number;
        }[];
      };
      claim_refunds: {
        Args: { p_limit: number };
        Returns: {
          amount_kobo: number;
          created_at: string;
          mode: string;
          provider_id: string;
          refund_id: string;
          transaction_reference: string;
        }[];
      };
      clean_up: { Args: Record<PropertyKey, never>; Returns: Json };
      close_payout: { Args: { p_code: string; p_reason: string }; Returns: undefined };
      complete_stays: { Args: Record<PropertyKey, never>; Returns: number };
      confirm_payment: {
        Args: {
          p_amount_kobo: number;
          p_channel: string;
          p_currency: string;
          p_provider_id: string;
          p_reference: string;
        };
        Returns: string;
      };
      create_booking: {
        Args: { p_guest: string; p_guests: number; p_in: string; p_listing: string; p_out: string };
        Returns: {
          cancelled_at: string | null;
          cancelled_by: string | null;
          check_in: string;
          check_out: string;
          cleaning_fee_kobo: number;
          code: string;
          confirmed_at: string | null;
          created_at: string;
          guest_id: string;
          guests: number;
          hold_expires_at: string;
          host_id: string;
          id: string;
          listing_id: string;
          nightly_price_kobo: number;
          service_fee_kobo: number;
          status: Database['public']['Enums']['booking_status'];
          stay: unknown;
          subtotal_kobo: number;
          tax_kobo: number;
          total_kobo: number;
        };
        SetofOptions: {
          from: '*';
          to: 'bookings';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      delete_account_data: { Args: { p_user: string }; Returns: undefined };
      expire_holds: { Args: Record<PropertyKey, never>; Returns: number };
      finish_notification: {
        Args: { p_id: string; p_status: Database['public']['Enums']['notification_status'] };
        Returns: undefined;
      };
      forget_sign_ins: { Args: { p_user: string }; Returns: undefined };
      hit_rate_limit: {
        Args: { p_bucket: string; p_max: number; p_window_seconds: number };
        Returns: boolean;
      };
      hold_payout: { Args: { p_code: string; p_reason: string }; Returns: undefined };
      host_bookings: {
        Args: Record<PropertyKey, never>;
        Returns: {
          check_in: string;
          check_out: string;
          code: string;
          guest_first_name: string;
          guest_phone: string;
          guests: number;
          id: string;
          listing_id: string;
          listing_title: string;
          payout_kobo: number;
          payout_paid_at: string;
          payout_status: Database['public']['Enums']['payout_status'];
          status: Database['public']['Enums']['booking_status'];
        }[];
      };
      host_money: {
        Args: Record<PropertyKey, never>;
        Returns: {
          due_kobo: number;
          paid_kobo: number;
        }[];
      };
      import_listing: { Args: { p: Json; p_dry_run?: boolean }; Returns: string };
      is_available: { Args: { p_in: string; p_listing: string; p_out: string }; Returns: boolean };
      is_live_user: { Args: Record<PropertyKey, never>; Returns: boolean };
      is_operator: { Args: Record<PropertyKey, never>; Returns: boolean };
      km_between: {
        Args: { lat1: number; lat2: number; lng1: number; lng2: number };
        Returns: number;
      };
      mark_payout_paid: { Args: { p_code: string; p_note: string }; Returns: number };
      mark_read: { Args: { p_conversation: string; p_seen: string }; Returns: undefined };
      my_booked_stays: {
        Args: Record<PropertyKey, never>;
        Returns: {
          area: string;
          check_in_time: string;
          check_out_time: string;
          host_first_name: string;
          listing_id: string;
          title: string;
        }[];
      };
      my_conversations: {
        Args: { p_conversation?: string };
        Returns: {
          booked: boolean;
          can_send: boolean;
          i_am_host: boolean;
          i_blocked: boolean;
          id: string;
          last_body: string;
          last_is_mine: boolean;
          last_message_at: string;
          listing_area: string;
          listing_id: string;
          listing_title: string;
          other_first_name: string;
          other_id: string;
          unread: number;
        }[];
      };
      open_refund: {
        Args: { p_provider_id: string; p_transaction_reference: string };
        Returns: {
          provider_id: string;
          refund_id: string;
        }[];
      };
      payments_to_reconcile: { Args: { p_limit: number }; Returns: string[] };
      payout_for_update: {
        Args: { p_code: string };
        Returns: {
          amount_kobo: number;
          booking_id: string;
          decided_at: string | null;
          host_id: string;
          note: string | null;
          paid_at: string | null;
          started_at: string | null;
          status: Database['public']['Enums']['payout_status'];
        };
        SetofOptions: {
          from: '*';
          to: 'payouts';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      payout_limit: { Args: { p_booking: string }; Returns: number };
      place_and_children: { Args: { p_slugs: string[] }; Returns: string[] };
      publish_listing: { Args: { p_ref: string }; Returns: string };
      queue_checkins: { Args: Record<PropertyKey, never>; Returns: number };
      queue_notification: {
        Args: {
          p_booking: string;
          p_conversation: string;
          p_kind: Database['public']['Enums']['notification_kind'];
          p_refund?: string;
          p_users: string[];
        };
        Returns: undefined;
      };
      queue_operator_alert: { Args: { p_alert: string }; Returns: number };
      quote_booking: {
        Args: { p_guests: number; p_in: string; p_listing: string; p_out: string };
        Returns: {
          cleaning_fee_kobo: number;
          nightly_price_kobo: number;
          nights: number;
          service_fee_kobo: number;
          subtotal_kobo: number;
          tax_kobo: number;
          total_kobo: number;
        }[];
      };
      refund_completed_stay: { Args: { p_amount_kobo: number; p_code: string }; Returns: string };
      refund_demo_payment: {
        Args: { p_amount_kobo: number; p_note: string; p_reference: string };
        Returns: number;
      };
      refund_rules: {
        Args: Record<PropertyKey, never>;
        Returns: {
          full_refund_days: number;
          partial_refund_bps: number;
          partial_refund_days: number;
        }[];
      };
      refund_sent: { Args: { p_provider_id: string; p_refund: string }; Returns: undefined };
      register_push_token: { Args: { p_token: string }; Returns: undefined };
      release_payout: {
        Args: { p_amount_kobo: number; p_code: string; p_reason: string };
        Returns: undefined;
      };
      release_push_token: { Args: { p_token: string }; Returns: undefined };
      reopen_payout: {
        Args: { p_code: string; p_reason: string };
        Returns: Database['public']['Enums']['payout_status'];
      };
      report_crash: {
        Args: {
          p_app_version: string;
          p_kind: string;
          p_platform: string;
          p_screen: string;
          p_stack: string;
        };
        Returns: undefined;
      };
      sample_ok: { Args: { p_is_sample: boolean }; Returns: boolean };
      search_listings: {
        Args: { p: Json; p_limit?: number; p_offset?: number };
        Returns: {
          area_name: string;
          area_slug: string;
          bathrooms: number;
          bedrooms: number;
          beds: number;
          cleaning_fee_kobo: number;
          distance_km: number;
          id: string;
          matched_vibes: number;
          max_guests: number;
          nightly_price_kobo: number;
          photo_alt: string;
          photo_path: string;
          property_type: Database['public']['Enums']['property_type'];
          public_lat: number;
          public_lng: number;
          tags: string[];
          title: string;
          total_count: number;
          total_kobo: number;
        }[];
      };
      search_listings_unchecked: {
        Args: { p: Json; p_limit?: number; p_offset?: number };
        Returns: {
          area_name: string;
          area_slug: string;
          bathrooms: number;
          bedrooms: number;
          beds: number;
          cleaning_fee_kobo: number;
          distance_km: number;
          id: string;
          matched_vibes: number;
          max_guests: number;
          nightly_price_kobo: number;
          photo_alt: string;
          photo_path: string;
          property_type: Database['public']['Enums']['property_type'];
          public_lat: number;
          public_lng: number;
          tags: string[];
          title: string;
          total_count: number;
          total_kobo: number;
        }[];
      };
      set_refund_status: {
        Args: {
          p_provider_id?: string;
          p_refund: string;
          p_status: Database['public']['Enums']['refund_status'];
        };
        Returns: string;
      };
      settle_payment_by_hand: {
        Args: { p_never_reported?: boolean; p_note: string; p_reference: string };
        Returns: undefined;
      };
      settle_refund_by_hand: { Args: { p_refund: string; p_transfer: string }; Returns: undefined };
      start_conversation: { Args: { p_listing: string }; Returns: string };
      start_demo_payment: {
        Args: { p_amount_kobo: number; p_callback_url: string; p_reference: string };
        Returns: undefined;
      };
      start_payment: {
        Args: { p_booking: string; p_guest: string; p_reference: string };
        Returns: number;
      };
      start_payout: {
        Args: { p_code: string };
        Returns: {
          host_email: string;
          host_first_name: string;
          host_id: string;
          naira: number;
        }[];
      };
      tax_rate_bps: { Args: { p_area: string }; Returns: number };
      tell_operators: { Args: { p_counts: Json }; Returns: undefined };
      tidy_demo_guests: { Args: Record<PropertyKey, never>; Returns: number };
      unavailable_nights: {
        Args: { p_from: string; p_listing: string; p_to: string };
        Returns: {
          night: string;
        }[];
      };
      unblock_dates: {
        Args: { p_from: string; p_listing: string; p_to: string };
        Returns: undefined;
      };
      warn_crashes: { Args: Record<PropertyKey, never>; Returns: number };
      warn_operator: { Args: Record<PropertyKey, never>; Returns: Json };
    };
    Enums: {
      booking_status: 'held' | 'confirmed' | 'completed' | 'expired' | 'cancelled';
      listing_status: 'draft' | 'published' | 'paused';
      notification_channel: 'push' | 'email';
      notification_kind:
        | 'booking_confirmed'
        | 'booking_cancelled'
        | 'payment_refunded'
        | 'checkin_tomorrow'
        | 'new_message'
        | 'operator_alert';
      notification_status: 'queued' | 'sent' | 'skipped' | 'failed';
      payment_status: 'initialized' | 'succeeded' | 'failed';
      payout_status: 'due' | 'paid' | 'withheld';
      place_kind: 'state' | 'city' | 'zone' | 'area' | 'landmark';
      property_type:
        | 'apartment'
        | 'house'
        | 'duplex'
        | 'studio'
        | 'penthouse'
        | 'villa'
        | 'guesthouse'
        | 'hotel_room';
      refund_status: 'requested' | 'processing' | 'needs_attention' | 'processed' | 'failed';
      tag_kind: 'amenity' | 'vibe';
      user_role: 'host' | 'operator';
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, 'public'>];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    ? (DefaultSchema['Tables'] & DefaultSchema['Views'])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema['Enums'] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums']
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums'][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema['Enums']
    ? DefaultSchema['Enums'][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema['CompositeTypes'] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes']
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes'][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema['CompositeTypes']
    ? DefaultSchema['CompositeTypes'][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {
      booking_status: ['held', 'confirmed', 'completed', 'expired', 'cancelled'],
      listing_status: ['draft', 'published', 'paused'],
      notification_channel: ['push', 'email'],
      notification_kind: [
        'booking_confirmed',
        'booking_cancelled',
        'payment_refunded',
        'checkin_tomorrow',
        'new_message',
        'operator_alert',
      ],
      notification_status: ['queued', 'sent', 'skipped', 'failed'],
      payment_status: ['initialized', 'succeeded', 'failed'],
      payout_status: ['due', 'paid', 'withheld'],
      place_kind: ['state', 'city', 'zone', 'area', 'landmark'],
      property_type: [
        'apartment',
        'house',
        'duplex',
        'studio',
        'penthouse',
        'villa',
        'guesthouse',
        'hotel_room',
      ],
      refund_status: ['requested', 'processing', 'needs_attention', 'processed', 'failed'],
      tag_kind: ['amenity', 'vibe'],
      user_role: ['host', 'operator'],
    },
  },
} as const;
