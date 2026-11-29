#ifndef BOARD_H
#define BOARD_H

/*
 * Which robot PCB this firmware drives (robot/docs/pcb-v2-decision-2026-11-20.md).
 *
 *   BOARD_PCB_V2 = 1 (default, the robot from 28/11/2026): PCB V2. Right wheel encoder on TIM1
 *                    PA8/PA9 (AF6), PAN STEP on PC4, TILT STEP on PC6, PB8 only BOOT0 (10k to GND).
 *   BOARD_PCB_V2 = 0: the first PCB. Right encoder on TIM8 PC6/PB8, PAN/TILT STEP on PA8/PA9.
 *
 * Everything else (wheels, sonars, IMU, ALM, contactor, head DIR/nEN, receiver G on PB9) is on the
 * same pins on both. Only the moved pins live here; the rest come from main.h (CubeMX). The .ioc
 * still names PA8/PA9 as the head's STEP outputs: MX_GPIO_Init drives them low at boot, which is
 * harmless on V2 because the encoder receiver is off until MotorEncoder_Init has taken them over.
 * Include after main.h (GPIOx and GPIO_PIN_x come from the HAL).
 */
#ifndef BOARD_PCB_V2
#define BOARD_PCB_V2 1
#endif

#if BOARD_PCB_V2
#define BOARD_PAN_STEP_PORT      GPIOC
#define BOARD_PAN_STEP_PIN       GPIO_PIN_4
#define BOARD_TILT_STEP_PORT     GPIOC
#define BOARD_TILT_STEP_PIN      GPIO_PIN_6
#else
#define BOARD_PAN_STEP_PORT      GPIOA
#define BOARD_PAN_STEP_PIN       GPIO_PIN_8
#define BOARD_TILT_STEP_PORT     GPIOA
#define BOARD_TILT_STEP_PIN      GPIO_PIN_9
#endif

#endif /* BOARD_H */
