// Written by blender/bake_light.py (and bake_ao.py). Paths are relative to public/.
// Lightmaps: texture.colorSpace = SRGBColorSpace; texture.flipY = flipY; texture.channel = channel;
//            material.lightMapIntensity = moods[mood].range * k   (range differs per mood, k = PI)
export default {
  "living_room": {
    "glb": "models/baked/living_room.glb",
    "flipY": false,
    "channel": 1,
    "k": 3.141592653589793,
    "atlasPx": 2048,
    "samples": 48,
    "preset": "final",
    "moods": {
      "day": {
        "atlas": "models/baked/living_room_light_day.jpg",
        "range": 1.5,
        "slats": {
          "SLATS_wall_s": "models/baked/living_room_SLATS_wall_s_day.jpg",
          "SLATS_wall_m": "models/baked/living_room_SLATS_wall_m_day.jpg",
          "SLATS_wall_l": "models/baked/living_room_SLATS_wall_l_day.jpg"
        },
        "probe": "models/baked/living_room_probe_day.jpg",
        "sky": "models/baked/living_room_sky_day.jpg"
      },
      "evening": {
        "atlas": "models/baked/living_room_light_evening.jpg",
        "range": 1.5,
        "slats": {
          "SLATS_wall_s": "models/baked/living_room_SLATS_wall_s_evening.jpg",
          "SLATS_wall_m": "models/baked/living_room_SLATS_wall_m_evening.jpg",
          "SLATS_wall_l": "models/baked/living_room_SLATS_wall_l_evening.jpg"
        },
        "probe": "models/baked/living_room_probe_evening.jpg",
        "sky": "models/baked/living_room_sky_evening.jpg"
      },
      "led": {
        "atlas": "models/baked/living_room_light_led.jpg",
        "range": 1.5,
        "slats": {
          "SLATS_wall_s": "models/baked/living_room_SLATS_wall_s_led.jpg",
          "SLATS_wall_m": "models/baked/living_room_SLATS_wall_m_led.jpg",
          "SLATS_wall_l": "models/baked/living_room_SLATS_wall_l_led.jpg"
        },
        "probe": "models/baked/living_room_probe_led.jpg",
        "sky": "models/baked/living_room_sky_led.jpg"
      }
    },
    "slats": {
      "SLATS_wall_s": {
        "size": [
          2048,
          384
        ],
        "default": false
      },
      "SLATS_wall_m": {
        "size": [
          2048,
          384
        ],
        "default": true
      },
      "SLATS_wall_l": {
        "size": [
          2048,
          384
        ],
        "default": false
      }
    },
    "range": 1.5,
    "vertexLight": {
      "attrs": {
        "day": "_lm_day",
        "evening": "_lm_evening",
        "led": "_lm_led"
      },
      "k": 3.141592653589793,
      "objects": [
        "tv_cabinet",
        "decor_vase_tv",
        "decor_frame_tv",
        "decor_console",
        "decor_succulent_tv",
        "sofa_leg_0",
        "sofa_leg_1",
        "sofa_leg_2",
        "sofa_leg_3",
        "sofa_base",
        "sofa_back",
        "sofa_arm_0",
        "sofa_arm_1",
        "sofa_seat_0",
        "sofa_backcush_0",
        "sofa_seat_1",
        "sofa_backcush_1",
        "sofa_seat_2",
        "sofa_backcush_2",
        "sofa_pillow_0",
        "sofa_pillow_1",
        "coffee_table",
        "decor_bowl",
        "decor_brass_a",
        "decor_brass_b",
        "armchair",
        "side_table",
        "decor_vase_corner",
        "pendant_rod",
        "pendant_rose",
        "LAMP_pendant",
        "plant",
        "plant_soil",
        "balcony_planter",
        "balcony_plant_0",
        "balcony_plant_1",
        "balcony_plant_2",
        "sideboard",
        "mirror_frame",
        "table_lamp_base",
        "table_lamp_stem",
        "decor_vase_side",
        "decor_elephant",
        "shelving",
        "shelf_books_1",
        "shelf_ceramic_vase_01_2",
        "shelf_books_3",
        "shelf_wooden_bowl_01_4",
        "shelf_standing_picture_frame_01_5",
        "shelf_books_6",
        "shelf_ceramic_vase_04_7",
        "shelf_potted_plant_04_8",
        "shelf_brass_vase_03_9",
        "shelf_books_10",
        "shelf_ceramic_vase_02_11",
        "shelf_carved_wooden_elephant_12",
        "shelf_books_13"
      ]
    }
  },
  "exterior": {
    "glb": "models/baked/exterior.glb",
    "flipY": false,
    "channel": 1,
    "k": 3.141592653589793,
    "atlasPx": 2048,
    "samples": 48,
    "preset": "final",
    "moods": {
      "day": {
        "atlas": "models/baked/exterior_light_day.jpg",
        "range": 1.5,
        "slats": {
          "SLATS_facade_max3h": "models/baked/exterior_SLATS_facade_max3h_day.jpg",
          "SLATS_facade_max3v": "models/baked/exterior_SLATS_facade_max3v_day.jpg",
          "SLATS_facade_frontov": "models/baked/exterior_SLATS_facade_frontov_day.jpg",
          "SLATS_facade_frontoh": "models/baked/exterior_SLATS_facade_frontoh_day.jpg",
          "SLATS_accent_frontov": "models/baked/exterior_SLATS_accent_frontov_day.jpg",
          "SLATS_accent_frontoh": "models/baked/exterior_SLATS_accent_frontoh_day.jpg",
          "SLATS_accent_max3v": "models/baked/exterior_SLATS_accent_max3v_day.jpg",
          "SLATS_accent_max3h": "models/baked/exterior_SLATS_accent_max3h_day.jpg"
        },
        "probe": "models/baked/exterior_probe_day.jpg",
        "sky": "models/baked/exterior_sky_day.jpg"
      },
      "evening": {
        "atlas": "models/baked/exterior_light_evening.jpg",
        "range": 1.5,
        "slats": {
          "SLATS_facade_max3h": "models/baked/exterior_SLATS_facade_max3h_evening.jpg",
          "SLATS_facade_max3v": "models/baked/exterior_SLATS_facade_max3v_evening.jpg",
          "SLATS_facade_frontov": "models/baked/exterior_SLATS_facade_frontov_evening.jpg",
          "SLATS_facade_frontoh": "models/baked/exterior_SLATS_facade_frontoh_evening.jpg",
          "SLATS_accent_frontov": "models/baked/exterior_SLATS_accent_frontov_evening.jpg",
          "SLATS_accent_frontoh": "models/baked/exterior_SLATS_accent_frontoh_evening.jpg",
          "SLATS_accent_max3v": "models/baked/exterior_SLATS_accent_max3v_evening.jpg",
          "SLATS_accent_max3h": "models/baked/exterior_SLATS_accent_max3h_evening.jpg"
        },
        "probe": "models/baked/exterior_probe_evening.jpg",
        "sky": "models/baked/exterior_sky_evening.jpg"
      },
      "led": {
        "atlas": "models/baked/exterior_light_led.jpg",
        "range": 1.5,
        "slats": {
          "SLATS_facade_max3h": "models/baked/exterior_SLATS_facade_max3h_led.jpg",
          "SLATS_facade_max3v": "models/baked/exterior_SLATS_facade_max3v_led.jpg",
          "SLATS_facade_frontov": "models/baked/exterior_SLATS_facade_frontov_led.jpg",
          "SLATS_facade_frontoh": "models/baked/exterior_SLATS_facade_frontoh_led.jpg",
          "SLATS_accent_frontov": "models/baked/exterior_SLATS_accent_frontov_led.jpg",
          "SLATS_accent_frontoh": "models/baked/exterior_SLATS_accent_frontoh_led.jpg",
          "SLATS_accent_max3v": "models/baked/exterior_SLATS_accent_max3v_led.jpg",
          "SLATS_accent_max3h": "models/baked/exterior_SLATS_accent_max3h_led.jpg"
        },
        "probe": "models/baked/exterior_probe_led.jpg",
        "sky": "models/baked/exterior_sky_led.jpg"
      }
    },
    "slats": {
      "SLATS_facade_max3h": {
        "size": [
          1024,
          256
        ],
        "default": true
      },
      "SLATS_facade_max3v": {
        "size": [
          1024,
          384
        ],
        "default": false
      },
      "SLATS_facade_frontov": {
        "size": [
          2048,
          384
        ],
        "default": false
      },
      "SLATS_facade_frontoh": {
        "size": [
          1024,
          640
        ],
        "default": false
      },
      "SLATS_accent_frontov": {
        "size": [
          384,
          128
        ],
        "default": true
      },
      "SLATS_accent_frontoh": {
        "size": [
          64,
          640
        ],
        "default": false
      },
      "SLATS_accent_max3v": {
        "size": [
          128,
          128
        ],
        "default": false
      },
      "SLATS_accent_max3h": {
        "size": [
          64,
          256
        ],
        "default": false
      }
    },
    "range": 1.5,
    "vertexLight": {
      "attrs": {
        "day": "_lm_day",
        "evening": "_lm_evening",
        "led": "_lm_led"
      },
      "k": 3.141592653589793,
      "objects": [
        "NEIGH_left",
        "NEIGH_right",
        "NEIGH_back",
        "NEIGH_front",
        "STREET",
        "PLANTS_bed_left",
        "PLANTS_bed_front",
        "PLANTS_bed_house",
        "PLANTS_strip_house",
        "PLANTS_strip_drive",
        "PLANTS_trough",
        "PLANTS_terrace",
        "TREE_0",
        "TREE_1",
        "TREE_2",
        "TREE_3",
        "TREE_4",
        "TREE_5",
        "TREE_6",
        "PLANT_pot_0",
        "PLANT_pot_1",
        "PLANTS_tufts",
        "PROP_bistro",
        "PROP_sofa",
        "PROP_table",
        "PROP_car",
        "PROP_aircon",
        "PROP_hose",
        "PROP_gate",
        "LAMP_wall_0",
        "LAMP_wall_1",
        "LAMP_wall_2"
      ]
    }
  },
  "bedroom": {
    "glb": "models/baked/bedroom.glb",
    "flipY": false,
    "channel": 1,
    "k": 3.141592653589793,
    "atlasPx": 2048,
    "samples": 48,
    "preset": "final",
    "moods": {
      "day": {
        "atlas": "models/baked/bedroom_light_day.jpg",
        "range": 1.5,
        "slats": {
          "SLATS_ceiling_welo": "models/baked/bedroom_SLATS_ceiling_welo_day.jpg",
          "SLATS_headboard_s": "models/baked/bedroom_SLATS_headboard_s_day.jpg",
          "SLATS_headboard_m": "models/baked/bedroom_SLATS_headboard_m_day.jpg",
          "SLATS_headboard_l": "models/baked/bedroom_SLATS_headboard_l_day.jpg"
        },
        "probe": "models/baked/bedroom_probe_day.jpg",
        "sky": "models/baked/bedroom_sky_day.jpg"
      },
      "evening": {
        "atlas": "models/baked/bedroom_light_evening.jpg",
        "range": 1.5,
        "slats": {
          "SLATS_ceiling_welo": "models/baked/bedroom_SLATS_ceiling_welo_evening.jpg",
          "SLATS_headboard_s": "models/baked/bedroom_SLATS_headboard_s_evening.jpg",
          "SLATS_headboard_m": "models/baked/bedroom_SLATS_headboard_m_evening.jpg",
          "SLATS_headboard_l": "models/baked/bedroom_SLATS_headboard_l_evening.jpg"
        },
        "probe": "models/baked/bedroom_probe_evening.jpg",
        "sky": "models/baked/bedroom_sky_evening.jpg"
      },
      "led": {
        "atlas": "models/baked/bedroom_light_led.jpg",
        "range": 1.5,
        "slats": {
          "SLATS_ceiling_welo": "models/baked/bedroom_SLATS_ceiling_welo_led.jpg",
          "SLATS_headboard_s": "models/baked/bedroom_SLATS_headboard_s_led.jpg",
          "SLATS_headboard_m": "models/baked/bedroom_SLATS_headboard_m_led.jpg",
          "SLATS_headboard_l": "models/baked/bedroom_SLATS_headboard_l_led.jpg"
        },
        "probe": "models/baked/bedroom_probe_led.jpg",
        "sky": "models/baked/bedroom_sky_led.jpg"
      }
    },
    "slats": {
      "SLATS_ceiling_welo": {
        "size": [
          2048,
          384
        ],
        "default": true
      },
      "SLATS_headboard_s": {
        "size": [
          2048,
          384
        ],
        "default": false
      },
      "SLATS_headboard_m": {
        "size": [
          2048,
          384
        ],
        "default": false
      },
      "SLATS_headboard_l": {
        "size": [
          2048,
          384
        ],
        "default": true
      }
    },
    "range": 1.5,
    "vertexLight": {
      "attrs": {
        "day": "_lm_day",
        "evening": "_lm_evening",
        "led": "_lm_led"
      },
      "k": 3.141592653589793,
      "objects": [
        "balcony_planter",
        "balcony_plant_0",
        "balcony_plant_1",
        "downlight_rings",
        "door_handle",
        "bed_plinth",
        "bed_base",
        "bed_mattress",
        "bed_headboard",
        "headboard_back",
        "bed_duvet",
        "bed_duvet_fold",
        "bed_throw",
        "pillow_back_l",
        "pillow_back_r",
        "pillow_front_l",
        "pillow_front_r",
        "pillow_lumbar",
        "bench",
        "bench_seat",
        "bedside_L",
        "LAMP_pendant_L",
        "bedside_R",
        "LAMP_pendant_R",
        "decor_clock",
        "decor_books_L",
        "decor_frame_R",
        "decor_succulent_R",
        "decor_books_R",
        "wardrobe_fittings",
        "ac_unit",
        "art_east",
        "dresser",
        "decor_vase_dresser",
        "decor_bowl",
        "decor_brass_a",
        "decor_brass_b",
        "decor_succulent_dresser",
        "decor_books_dresser",
        "decor_frame_dresser",
        "desk",
        "desk_frame",
        "desk_chair",
        "decor_vase_desk",
        "laptop",
        "decor_books_desk",
        "decor_succulent_desk",
        "art_south",
        "lounge_chair",
        "ottoman",
        "plant_chair",
        "plant_chair_soil",
        "planter",
        "planter_soil",
        "plant_tree",
        "fan"
      ]
    }
  }
};
